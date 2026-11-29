import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getServerSession: vi.fn(),
  getPostDetail: vi.fn(),
  updatePost: vi.fn(),
  deletePost: vi.fn(),
  enforceRateLimit: vi.fn(),
  getRequestIp: vi.fn(),
  isReviewImageUploadEnabled: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("next-auth", () => ({ getServerSession: mocks.getServerSession }));
vi.mock("@/app/lib/auth/options", () => ({ authOptions: {} }));
vi.mock("@/app/lib/posts/service", () => ({
  getPostDetail: mocks.getPostDetail,
  updatePost: mocks.updatePost,
  deletePost: mocks.deletePost,
}));
vi.mock("@/app/lib/security/rateLimit", () => ({
  enforceRateLimit: mocks.enforceRateLimit,
  getRequestIp: mocks.getRequestIp,
}));
vi.mock("@/app/lib/reviewImages/config", () => ({
  isReviewImageUploadEnabled: mocks.isReviewImageUploadEnabled,
}));

import { DELETE, GET, PATCH } from "./route";

const POST_ID = "33333333-3333-4333-8333-333333333333";
const USER_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const REGION_ID = "11111111-1111-4111-8111-111111111111";
const CATEGORY_ID = "22222222-2222-4222-8222-222222222222";
const UPDATED_AT = "2026-09-07T12:00:00.000Z";
const IMAGE_ID = "44444444-4444-4444-8444-444444444444";
const context = { params: Promise.resolve({ postId: POST_ID }) };

function reviewBody(overrides: Record<string, unknown> = {}) {
  return {
    storeName: "냉면과고기집",
    menuName: "물냉면",
    regionId: REGION_ID,
    categoryId: CATEGORY_ID,
    goodPoints: ["tasty"],
    badPoints: ["long_wait_time"],
    overallReview: null,
    updatedAt: UPDATED_AT,
    ...overrides,
  };
}

describe("GET /api/posts/[postId]", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getRequestIp.mockReturnValue("request-ip");
    mocks.enforceRateLimit.mockResolvedValue(null);
    mocks.isReviewImageUploadEnabled.mockReturnValue(true);
    mocks.getServerSession.mockResolvedValue({ user: { id: USER_ID } });
    mocks.getPostDetail.mockResolvedValue({ id: POST_ID });
  });

  it("returns the shared rate limit response before storage access", async () => {
    mocks.enforceRateLimit.mockResolvedValue(
      Response.json({ success: false, code: "RATE_LIMIT_EXCEEDED" }, { status: 429 }),
    );

    const response = await GET(
      new Request(`http://localhost/api/posts/${POST_ID}`),
      context,
    );

    expect(response.status).toBe(429);
    expect(mocks.getPostDetail).not.toHaveBeenCalled();
  });

  it("rejects an invalid review id before session and storage access", async () => {
    const response = await GET(new Request("http://localhost/api/posts/invalid"), {
      params: Promise.resolve({ postId: "invalid" }),
    });

    expect(response.status).toBe(400);
    expect((await response.json()).code).toBe("INVALID_POST_ID");
    expect(mocks.getServerSession).not.toHaveBeenCalled();
    expect(mocks.getPostDetail).not.toHaveBeenCalled();
  });

  it("passes the authenticated user to the detail service", async () => {
    const response = await GET(
      new Request(`http://localhost/api/posts/${POST_ID}`),
      context,
    );

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      success: true,
      data: { post: { id: POST_ID } },
    });
    expect(mocks.getPostDetail).toHaveBeenCalledWith(POST_ID, USER_ID);
  });

  it("maps a missing review to the public 404 contract", async () => {
    mocks.getPostDetail.mockResolvedValue(null);

    const response = await GET(
      new Request(`http://localhost/api/posts/${POST_ID}`),
      context,
    );

    expect(response.status).toBe(404);
    expect((await response.json()).code).toBe("POST_NOT_FOUND");
  });
});

describe("guest detail timing", () => {
  const windowEnv = "POST_DETAIL_PROD_TIMING_WINDOW";
  const start = Date.parse("2026-11-27T00:00:00Z");
  const end = Date.parse("2026-11-27T00:10:00Z");
  const window = "2026-11-27T00:00:00Z/2026-11-27T00:10:00Z";
  const post = { id: POST_ID, content: "not included in diagnostic logs" };
  const request = (method = "GET") =>
    new Request(`https://example.test/api/posts/${POST_ID}`, { method });
  const getTimingLogs = () => vi.mocked(console.info).mock.calls;
  let wallTime: number;
  let clock: number;

  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("VERCEL_ENV", "production");
    vi.stubEnv(windowEnv, window);
    wallTime = start;
    clock = 100;
    vi.spyOn(Date, "now").mockImplementation(() => wallTime);
    vi.spyOn(performance, "now").mockImplementation(() => clock);
    vi.spyOn(console, "info").mockImplementation(() => {});
    mocks.getRequestIp.mockReturnValue("request-ip");
    mocks.enforceRateLimit.mockImplementation(async () => {
      clock += 24;
      return null;
    });
    mocks.getServerSession.mockImplementation(async () => {
      clock += 7;
      return null;
    });
    mocks.getPostDetail.mockImplementation(async (_id, _user, timing) => {
      const lookup = async () => {
        clock += 41;
        return post;
      };
      const result = timing ? await timing.measure("supabaseLookupMs", lookup) : await lookup();
      clock += 5;
      return result;
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  });

  it("logs exactly the four measured durations and preserves the uninstrumented response", async () => {
    const measured = await GET(request(), context);
    expect(measured.status).toBe(200);
    expect(mocks.enforceRateLimit).toHaveBeenCalledTimes(1);
    expect(mocks.getServerSession).toHaveBeenCalledTimes(1);
    expect(mocks.getPostDetail).toHaveBeenCalledTimes(1);
    expect(getTimingLogs()).toEqual([[JSON.stringify({
      event: "post_detail_guest_timing",
      httpStatus: 200,
      rateLimitMs: 24,
      sessionMs: 7,
      supabaseLookupMs: 41,
      handlerMs: 77,
    })]]);

    vi.stubEnv(windowEnv, undefined);
    const unmeasured = await GET(request(), context);
    expect(unmeasured.status).toBe(measured.status);
    expect([...unmeasured.headers]).toEqual([...measured.headers]);
    expect(await unmeasured.json()).toEqual(await measured.json());
    expect(getTimingLogs()).toHaveLength(1);
    expect(mocks.enforceRateLimit).toHaveBeenCalledTimes(2);
    expect(mocks.getServerSession).toHaveBeenCalledTimes(2);
    expect(mocks.getPostDetail).toHaveBeenCalledTimes(2);
    for (const index of [0, 1]) {
      expect(mocks.enforceRateLimit.mock.invocationCallOrder[index]).toBeLessThan(
        mocks.getServerSession.mock.invocationCallOrder[index],
      );
      expect(mocks.getServerSession.mock.invocationCallOrder[index]).toBeLessThan(
        mocks.getPostDetail.mock.invocationCallOrder[index],
      );
    }
  });

  it.each([
    [429, "RATE_LIMIT_EXCEEDED"],
    [503, "RATE_LIMIT_UNAVAILABLE"],
  ] as const)("preserves the shared %s response with and without timing", async (status, code) => {
    const headers = new Headers({ "Cache-Control": "no-store" });
    if (status === 429) headers.set("Retry-After", "60");
    const blocked = Response.json({ success: false, code }, { status, headers });
    mocks.enforceRateLimit.mockImplementation(async () => blocked.clone());

    const measured = await GET(request(), context);
    vi.stubEnv(windowEnv, undefined);
    const unmeasured = await GET(request(), context);

    expect(measured.status).toBe(status);
    expect(unmeasured.status).toBe(status);
    expect([...measured.headers]).toEqual([...blocked.headers]);
    expect([...unmeasured.headers]).toEqual([...blocked.headers]);
    expect(await measured.json()).toEqual({ success: false, code });
    expect(await unmeasured.json()).toEqual({ success: false, code });
    expect(mocks.enforceRateLimit).toHaveBeenCalledTimes(2);
    expect(mocks.getServerSession).not.toHaveBeenCalled();
    expect(mocks.getPostDetail).not.toHaveBeenCalled();
    expect(getTimingLogs()).toEqual([]);
  });

  it.each([
    ["unset", undefined],
    ["empty", ""],
    ["time offset instead of UTC Z", "2026-11-27T00:00:00+00:00/2026-11-27T00:05:00Z"],
    ["normalized invalid date", "2026-02-30T00:00:00Z/2026-03-02T00:05:00Z"],
    ["excess duration", "2026-11-27T00:00:00Z/2026-11-27T00:10:01Z"],
    ["reverse", "2026-11-27T00:05:00Z/2026-11-27T00:00:00Z"],
    ["zero width", "2026-11-27T00:00:00Z/2026-11-27T00:00:00Z"],
    ["trailing newline", `${window}\n`],
  ])("does not record a %s window", async (_description, value) => {
    vi.stubEnv(windowEnv, value);
    if (_description === "normalized invalid date") wallTime = Date.parse("2026-03-02T00:00:00Z");
    expect((await GET(request(), context)).status).toBe(200);
    expect(getTimingLogs()).toEqual([]);
    expect(mocks.getPostDetail).toHaveBeenCalledWith(POST_ID, undefined);
  });

  it.each([start - 1, end])("does not record outside the allowed time at %d", async (time) => {
    wallTime = time;
    expect((await GET(request(), context)).status).toBe(200);
    expect(getTimingLogs()).toEqual([]);
    expect(mocks.getPostDetail).toHaveBeenCalledWith(POST_ID, undefined);
  });

  it("suppresses a result when the window expires during the request", async () => {
    mocks.getPostDetail.mockImplementation(async (_id, _user, timing) => timing
      ? timing.measure("supabaseLookupMs", async () => {
          wallTime = end;
          clock += 8;
          return post;
        })
      : post);
    expect((await GET(request(), context)).status).toBe(200);
    expect(getTimingLogs()).toEqual([]);
  });

  it.each([
    ["production", "preview", "GET"],
    ["production", undefined, "GET"],
    ["development", "production", "GET"],
    ["production", "production", "HEAD"],
  ] as const)("does not record with NODE_ENV=%s, VERCEL_ENV=%s, method=%s", async (nodeEnv, vercelEnv, method) => {
    vi.stubEnv("NODE_ENV", nodeEnv);
    vi.stubEnv("VERCEL_ENV", vercelEnv);
    expect((await GET(request(method), context)).status).toBe(200);
    expect(getTimingLogs()).toEqual([]);
    expect(mocks.getPostDetail).toHaveBeenCalledWith(POST_ID, undefined);
  });

  it.each([
    ["logged-in session", { user: { id: USER_ID } }],
    ["incomplete session", {}],
  ])("does not record a %s", async (_description, session) => {
    mocks.getServerSession.mockResolvedValue(session);
    expect((await GET(request(), context)).status).toBe(200);
    expect(getTimingLogs()).toEqual([]);
    expect(mocks.getPostDetail.mock.calls[0]).toHaveLength(2);
  });

  it.each([
    "next-auth.session-token=invalid",
    "unrelated=x; __Secure-next-auth.session-token.0=invalid; __Secure-next-auth.session-token.1=chunk",
    "next-auth.session-token",
    "unrelated=x; __Secure-next-auth.session-token.0",
  ])("does not assume a valid guest when a session cookie resolves to null (%s)", async (cookie) => {
    const incoming = request();
    incoming.headers.set("cookie", cookie);
    const response = await GET(incoming, context);
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ success: true, data: { post } });
    expect(getTimingLogs()).toEqual([]);
    expect(mocks.getPostDetail).toHaveBeenCalledExactlyOnceWith(POST_ID, undefined);
  });

  it("still times guests whose unrelated cookie contains session-like text", async () => {
    const incoming = request();
    incoming.headers.set("cookie", "notice=next-auth.session-token; consent=accepted");
    expect((await GET(incoming, context)).status).toBe(200);
    expect(getTimingLogs()).toHaveLength(1);
  });

  it("returns the detail without timing when diagnostic cookie inspection throws", async () => {
    const incoming = request();
    const getHeader = incoming.headers.get.bind(incoming.headers);
    vi.spyOn(incoming.headers, "get").mockImplementation((name) => {
      if (name === "cookie") throw new Error("diagnostic cookie inspection failed");
      return getHeader(name);
    });

    const response = await GET(incoming, context);
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ success: true, data: { post } });
    expect(mocks.enforceRateLimit).toHaveBeenCalledTimes(1);
    expect(mocks.getServerSession).toHaveBeenCalledTimes(1);
    expect(mocks.getPostDetail).toHaveBeenCalledExactlyOnceWith(POST_ID, undefined);
    expect(getTimingLogs()).toEqual([]);
  });

  it.each(["limited", "invalid ID", "no review", "session error", "lookup error"])("does not log %s", async (outcome) => {
    let routeContext = context;
    const expectedStatus = { limited: 429, "invalid ID": 400, "no review": 404, "session error": 500, "lookup error": 500 };
    if (outcome === "limited") mocks.enforceRateLimit.mockResolvedValue(new Response(null, { status: 429 }));
    if (outcome === "invalid ID") routeContext = { params: Promise.resolve({ postId: "invalid" }) };
    if (outcome === "no review") mocks.getPostDetail.mockResolvedValue(null);
    if (outcome === "session error") mocks.getServerSession.mockRejectedValue(new Error("session error"));
    if (outcome === "lookup error") mocks.getPostDetail.mockRejectedValue(new Error("lookup error"));
    expect((await GET(request(), routeContext)).status).toBe(expectedStatus[outcome as keyof typeof expectedStatus]);
    expect(getTimingLogs()).toEqual([]);
  });

  it("does not log an incomplete timing row when a clock reading fails", async () => {
    mocks.getServerSession.mockImplementation(async () => {
      vi.mocked(performance.now).mockImplementationOnce(() => { throw new Error("clock failed"); });
      return null;
    });
    const response = await GET(request(), context);
    expect(response.status).toBe(200);
    expect(getTimingLogs()).toEqual([]);
    expect(mocks.getPostDetail).toHaveBeenCalledTimes(1);
  });

  it("preserves the detail response and makes no retry when duration calculation throws", async () => {
    const round = Math.round;
    const rounding = vi.spyOn(Math, "round").mockImplementation((value) => {
      if (value === 2_400) throw new Error("diagnostic duration calculation failed");
      return round(value);
    });

    const response = await GET(request(), context);
    expect(rounding).toHaveBeenCalledWith(2_400);
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ success: true, data: { post } });
    expect(mocks.enforceRateLimit).toHaveBeenCalledTimes(1);
    expect(mocks.getServerSession).toHaveBeenCalledTimes(1);
    expect(mocks.getPostDetail).toHaveBeenCalledTimes(1);
    expect(getTimingLogs()).toEqual([]);
  });

  it("still returns the same detail when the logger throws", async () => {
    vi.mocked(console.info).mockImplementation(() => { throw new Error("logger failed"); });
    const response = await GET(request(), context);
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ success: true, data: { post } });
    expect(getTimingLogs()).toHaveLength(1);
    expect(mocks.getPostDetail).toHaveBeenCalledTimes(1);
  });
});

describe("PATCH /api/posts/[postId]", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getServerSession.mockResolvedValue({ user: { id: USER_ID } });
    mocks.enforceRateLimit.mockResolvedValue(null);
    mocks.isReviewImageUploadEnabled.mockReturnValue(true);
    mocks.updatePost.mockResolvedValue({
      status: "ok",
      post: { id: POST_ID, updatedAt: "2026-09-07T12:01:00.000Z" },
    });
  });

  it("returns a non-cacheable response for an unauthenticated request", async () => {
    mocks.getServerSession.mockResolvedValue(null);
    const response = await PATCH(
      new Request(`http://localhost/api/posts/${POST_ID}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(reviewBody()),
      }),
      context,
    );

    expect(response.status).toBe(401);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect((await response.json()).code).toBe("UNAUTHORIZED");
    expect(mocks.updatePost).not.toHaveBeenCalled();
    expect(mocks.enforceRateLimit).not.toHaveBeenCalled();
  });

  it("returns 409 when another edit won the optimistic lock", async () => {
    mocks.updatePost.mockResolvedValue({ status: "conflict" });
    const response = await PATCH(
      new Request(`http://localhost/api/posts/${POST_ID}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(reviewBody()),
      }),
      context,
    );

    expect(response.status).toBe(409);
    expect((await response.json()).code).toBe("REVIEW_CONFLICT");
  });

  it("returns a non-cacheable response when a user does not own the review", async () => {
    mocks.updatePost.mockResolvedValue({ status: "forbidden" });
    const response = await PATCH(
      new Request(`http://localhost/api/posts/${POST_ID}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(reviewBody()),
      }),
      context,
    );

    expect(response.status).toBe(403);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect((await response.json()).code).toBe("FORBIDDEN");
  });

  it("updates a valid owned review with the expected timestamp", async () => {
    const response = await PATCH(
      new Request(`http://localhost/api/posts/${POST_ID}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(reviewBody()),
      }),
      context,
    );

    expect(response.status).toBe(200);
    expect(mocks.updatePost).toHaveBeenCalledWith(
      expect.objectContaining({
        postId: POST_ID,
        userId: USER_ID,
        expectedUpdatedAt: UPDATED_AT,
        imageAction: "keep",
        imageId: null,
      }),
    );
    expect(mocks.enforceRateLimit).toHaveBeenCalledWith({
      identifier: USER_ID,
      policy: "reviewManage",
    });
  });

  it.each([
    [null, "remove", null],
    [IMAGE_ID, "replace", IMAGE_ID],
  ])("maps imageId %s to the %s action", async (imageId, imageAction, expectedId) => {
    const response = await PATCH(
      new Request(`http://localhost/api/posts/${POST_ID}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(reviewBody({ imageId })),
      }),
      context,
    );

    expect(response.status).toBe(200);
    expect(mocks.updatePost).toHaveBeenCalledWith(
      expect.objectContaining({ imageAction, imageId: expectedId }),
    );
  });

  it("allows image removal while new uploads are disabled", async () => {
    mocks.isReviewImageUploadEnabled.mockReturnValue(false);

    const response = await PATCH(
      new Request(`http://localhost/api/posts/${POST_ID}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(reviewBody({ imageId: null })),
      }),
      context,
    );

    expect(response.status).toBe(200);
    expect(mocks.updatePost).toHaveBeenCalledWith(
      expect.objectContaining({ imageAction: "remove", imageId: null }),
    );
  });

  it("rejects image replacement while uploads are disabled", async () => {
    mocks.isReviewImageUploadEnabled.mockReturnValue(false);

    const response = await PATCH(
      new Request(`http://localhost/api/posts/${POST_ID}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(reviewBody({ imageId: IMAGE_ID })),
      }),
      context,
    );

    expect(response.status).toBe(503);
    expect((await response.json()).code).toBe("IMAGE_UPLOAD_DISABLED");
    expect(mocks.updatePost).not.toHaveBeenCalled();
  });

  it.each(["image_not_found", "image_forbidden", "image_invalid_state"])(
    "maps %s without exposing image ownership or state",
    async (status) => {
      mocks.updatePost.mockResolvedValue({ status });

      const response = await PATCH(
        new Request(`http://localhost/api/posts/${POST_ID}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(reviewBody({ imageId: IMAGE_ID })),
        }),
        context,
      );
      const body = await response.json();

      expect(response.status).toBe(400);
      expect(body.code).toBe("INVALID_REVIEW_IMAGE");
      expect(JSON.stringify(body)).not.toContain(status);
    },
  );

  it("maps an expired replacement image to a retryable conflict", async () => {
    mocks.updatePost.mockResolvedValue({ status: "image_expired" });

    const response = await PATCH(
      new Request(`http://localhost/api/posts/${POST_ID}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(reviewBody({ imageId: IMAGE_ID })),
      }),
      context,
    );

    expect(response.status).toBe(409);
    expect((await response.json()).code).toBe("IMAGE_EXPIRED");
  });
});

describe("DELETE /api/posts/[postId]", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getServerSession.mockResolvedValue({ user: { id: USER_ID } });
    mocks.enforceRateLimit.mockResolvedValue(null);
    mocks.deletePost.mockResolvedValue({ status: "ok" });
  });

  it("rejects a user who does not own the review", async () => {
    mocks.deletePost.mockResolvedValue({ status: "forbidden" });
    const response = await DELETE(
      new Request(`http://localhost/api/posts/${POST_ID}`, { method: "DELETE" }),
      context,
    );

    expect(response.status).toBe(403);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(await response.json()).toMatchObject({
      code: "FORBIDDEN",
      message: "해당 리뷰는 삭제할 수 없습니다.",
    });
  });

  it("rejects an unauthenticated request before the service call", async () => {
    mocks.getServerSession.mockResolvedValue(null);
    const response = await DELETE(
      new Request(`http://localhost/api/posts/${POST_ID}`, { method: "DELETE" }),
      context,
    );

    expect(response.status).toBe(401);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(mocks.deletePost).not.toHaveBeenCalled();
    expect(mocks.enforceRateLimit).not.toHaveBeenCalled();
  });
});
