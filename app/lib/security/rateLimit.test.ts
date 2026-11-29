import { createHash } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  redis: vi.fn(),
  limit: vi.fn(),
  recordSecurityEvent: vi.fn(),
  slidingWindow: vi.fn((requests: number, window: string) => ({ requests, window })),
  limiterOptions: [] as Array<{
    prefix: string;
    limiter: { requests: number; window: string };
  }>,
}));

vi.mock("server-only", () => ({}));
vi.mock("@upstash/redis", () => ({
  Redis: class Redis {
    constructor(options: unknown) {
      mocks.redis(options);
    }
  },
}));
vi.mock("@upstash/ratelimit", () => ({
  Ratelimit: class Ratelimit {
    static slidingWindow(requests: number, window: string) {
      return mocks.slidingWindow(requests, window);
    }

    constructor(options: {
      prefix: string;
      limiter: { requests: number; window: string };
    }) {
      mocks.limiterOptions.push(options);
    }

    limit = mocks.limit;
  },
}));
vi.mock("./securityEvent", () => ({
  recordSecurityEvent: mocks.recordSecurityEvent,
}));

describe("enforceRateLimit security events", () => {
  const qaBranch = "codex/post-detail-preview-qa";
  const qaOrigin = "https://scratch-fixture.upstash.io";
  const qaToken = "synthetic-qa-redis-token";
  const proofName = "POST_DETAIL_QA_REDIS_FINGERPRINT";
  const proof = createHash("sha256").update(qaOrigin).update("\0").update(qaToken).digest("hex");

  beforeEach(() => {
    vi.resetModules();
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("VERCEL_ENV", "production");
    vi.stubEnv("VERCEL_GIT_COMMIT_REF", undefined);
    vi.stubEnv(proofName, undefined);
    vi.stubEnv("UPSTASH_REDIS_REST_URL", "https://example.upstash.io");
    vi.stubEnv("UPSTASH_REDIS_REST_TOKEN", "test-token");
    vi.stubEnv(
      "RATE_LIMIT_IDENTIFIER_SECRET",
      "test-rate-limit-identifier-secret-that-is-long-enough",
    );
    mocks.limit.mockReset();
    mocks.redis.mockClear();
    mocks.recordSecurityEvent.mockReset();
    mocks.slidingWindow.mockClear();
    mocks.limiterOptions.length = 0;
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("fails closed and records an Upstash timeout", async () => {
    mocks.limit.mockResolvedValue({ reason: "timeout" });
    const { enforceRateLimit } = await import("./rateLimit");

    const response = await enforceRateLimit({
      identifier: "private-request-identifier",
      policy: "posts",
    });

    expect(response?.status).toBe(503);
    expect(mocks.recordSecurityEvent).toHaveBeenCalledWith({
      eventCode: "rate_limit_store_unavailable",
      policy: "posts",
      resultCode: "timeout",
    });
  });

  it("fails closed and records an Upstash request failure", async () => {
    mocks.limit.mockRejectedValue(new Error("private Upstash detail"));
    const { enforceRateLimit } = await import("./rateLimit");

    const response = await enforceRateLimit({
      identifier: "private-request-identifier",
      policy: "withdrawal",
    });

    expect(response?.status).toBe(503);
    expect(mocks.recordSecurityEvent).toHaveBeenCalledWith({
      eventCode: "rate_limit_store_unavailable",
      policy: "withdrawal",
      resultCode: "request_failed",
    });
  });

  it("configures review reports at five requests per ten minutes", async () => {
    await import("./rateLimit");

    expect(
      mocks.limiterOptions.find(
        ({ prefix }) => prefix === "food-review:production:report",
      )?.limiter,
    ).toEqual({ requests: 5, window: "10 m" });
  });

  it("configures review image uploads at five requests per ten minutes", async () => {
    await import("./rateLimit");

    expect(
      mocks.limiterOptions.find(
        ({ prefix }) => prefix === "food-review:production:reviewImageUpload",
      )?.limiter,
    ).toEqual({ requests: 5, window: "10 m" });
  });

  it("configures review image finalization at ten requests per ten minutes", async () => {
    await import("./rateLimit");

    expect(
      mocks.limiterOptions.find(
        ({ prefix }) => prefix === "food-review:production:reviewImageFinalize",
      )?.limiter,
    ).toEqual({ requests: 10, window: "10 m" });
  });

  function configureQa() {
    vi.stubEnv("VERCEL_ENV", "preview");
    vi.stubEnv("VERCEL_GIT_COMMIT_REF", qaBranch);
    vi.stubEnv("UPSTASH_REDIS_REST_URL", qaOrigin);
    vi.stubEnv("UPSTASH_REDIS_REST_TOKEN", qaToken);
    vi.stubEnv(proofName, proof);
    mocks.limit.mockResolvedValue({ success: true });
  }

  async function requestLimit() {
    const { enforceRateLimit } = await import("./rateLimit");
    return enforceRateLimit({ identifier: "fixture", policy: "posts" });
  }

  it.each([
    ["wrong URL", "UPSTASH_REDIS_REST_URL", "https://different-fixture.upstash.io"],
    ["wrong token", "UPSTASH_REDIS_REST_TOKEN", "incorrect-fixture-token"],
    ["missing URL", "UPSTASH_REDIS_REST_URL", undefined],
    ["missing token", "UPSTASH_REDIS_REST_TOKEN", undefined],
    ["missing proof", proofName, undefined],
    ["invalid proof", proofName, "not-a-fingerprint"],
    ["proof with a trailing newline", proofName, proof + "\n"],
    ["unexpected URL path", "UPSTASH_REDIS_REST_URL", qaOrigin + "/pipeline"],
    ["URL with leading whitespace", "UPSTASH_REDIS_REST_URL", " " + qaOrigin],
    ["URL containing a query", "UPSTASH_REDIS_REST_URL", qaOrigin + "?"],
    ["missing branch", "VERCEL_GIT_COMMIT_REF", undefined],
    ["missing environment", "VERCEL_ENV", undefined],
    ["QA branch marked Production", "VERCEL_ENV", "production"],
  ] as const)("rejects %s without initialising Redis", async (_label, name, value) => {
    configureQa();
    vi.stubEnv(name, value);

    const response = await requestLimit();

    expect(mocks.redis).not.toHaveBeenCalled();
    expect(mocks.limit).not.toHaveBeenCalled();
    expect(response?.status).toBe(503);
    expect(await response?.json()).toMatchObject({ code: "RATE_LIMIT_UNAVAILABLE" });
  });

  it("rejects missing deployment metadata in a production-mode process", async () => {
    configureQa();
    vi.stubEnv("VERCEL_GIT_COMMIT_REF", undefined);
    vi.stubEnv("VERCEL_ENV", undefined);

    const response = await requestLimit();

    expect(mocks.redis).not.toHaveBeenCalled();
    expect(mocks.limit).not.toHaveBeenCalled();
    expect(response?.status).toBe(503);
  });

  it("rejects an unexpected port even with a matching fingerprint", async () => {
    configureQa();
    const url = qaOrigin + ":8443";
    vi.stubEnv("UPSTASH_REDIS_REST_URL", url);
    vi.stubEnv(proofName, createHash("sha256").update(url).update("\0").update(qaToken).digest("hex"));

    expect((await requestLimit())?.status).toBe(503);
    expect(mocks.redis).not.toHaveBeenCalled();
    expect(mocks.limit).not.toHaveBeenCalled();
  });

  it("rejects a QA proof on a production-labelled process without Git metadata", async () => {
    configureQa();
    vi.stubEnv("VERCEL_GIT_COMMIT_REF", undefined);
    vi.stubEnv("VERCEL_ENV", "production");

    expect((await requestLimit())?.status).toBe(503);
    expect(mocks.redis).not.toHaveBeenCalled();
    expect(mocks.limit).not.toHaveBeenCalled();
  });

  it("allows the approved URL and token, including a trailing URL slash", async () => {
    configureQa();
    vi.stubEnv("UPSTASH_REDIS_REST_URL", qaOrigin + "/");

    expect(await requestLimit()).toBeNull();
    expect(mocks.redis).toHaveBeenCalledTimes(1);
    expect(mocks.limit).toHaveBeenCalledTimes(1);
  });

  it("keeps the existing path for an identified non-QA Preview branch", async () => {
    configureQa();
    vi.stubEnv("VERCEL_GIT_COMMIT_REF", "codex/other-fixture");
    vi.stubEnv(proofName, undefined);

    expect(await requestLimit()).toBeNull();
    expect(mocks.redis).toHaveBeenCalledTimes(1);
  });
});
