import "server-only";

import { createHash, timingSafeEqual } from "node:crypto";
import { Ratelimit } from "@upstash/ratelimit";
import { Redis } from "@upstash/redis";
import { NextResponse } from "next/server";
import {
  createRateLimitIdentifier,
  isValidRateLimitIdentifierSecret,
} from "./rateLimitIdentifier";
import { recordSecurityEvent } from "./securityEvent";

export type RateLimitPolicy =
  | "auth"
  | "like"
  | "posts"
  | "report"
  | "reviewCreate"
  | "reviewImageFinalize"
  | "reviewImageUpload"
  | "reviewManage"
  | "search"
  | "withdrawal";

const QA_BRANCH = "codex/post-detail-preview-qa";
const PRODUCTION_REDIS_HOST_SHA256 =
  "d43e731c26a91157e5f8ec2004ee82ff4121c307c501eecbe1fb200e370f4f4a";
const vercelEnv = process.env.VERCEL_ENV;
const gitBranch = process.env.VERCEL_GIT_COMMIT_REF;
const qaRedisFingerprint = process.env.POST_DETAIL_QA_REDIS_FINGERPRINT;
// A deployment without Git metadata must not silently bypass the Preview guard.
const requiresQaProof =
  gitBranch === QA_BRANCH ||
  qaRedisFingerprint !== undefined ||
  (!gitBranch?.trim() &&
    vercelEnv !== "production" &&
    (process.env.NODE_ENV === "production" ||
      vercelEnv !== undefined ||
      process.env.VERCEL === "1"));
const failsClosed = requiresQaProof || process.env.NODE_ENV === "production";

function isApprovedQaRedis(url: string, token: string) {
  if (gitBranch !== QA_BRANCH || vercelEnv !== "preview") {
    return false;
  }

  if (
    !qaRedisFingerprint ||
    !/^[a-f0-9]{64}$/.test(qaRedisFingerprint) ||
    !/^[A-Za-z0-9+/=_.-]{20,4096}$/.test(token)
  ) {
    return false;
  }

  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return false;
  }

  if (
    parsed.protocol !== "https:" ||
    parsed.port !== "" ||
    !/^[a-z0-9][a-z0-9.-]*\.upstash\.io$/.test(parsed.hostname) ||
    (url !== parsed.origin && url !== `${parsed.origin}/`)
  ) {
    return false;
  }

  const hostHash = createHash("sha256").update(parsed.hostname).digest("hex");
  if (hostHash === PRODUCTION_REDIS_HOST_SHA256) {
    return false;
  }

  const actual = createHash("sha256").update(parsed.origin).update("\0").update(token).digest();
  return timingSafeEqual(actual, Buffer.from(qaRedisFingerprint, "hex"));
}

const redisUrl = process.env.UPSTASH_REDIS_REST_URL;
const redisToken = process.env.UPSTASH_REDIS_REST_TOKEN;
const rateLimitIdentifierSecret = process.env.RATE_LIMIT_IDENTIFIER_SECRET;
const isConfigured = Boolean(
  redisUrl &&
    redisToken &&
    isValidRateLimitIdentifierSecret(rateLimitIdentifierSecret) &&
    (!requiresQaProof || isApprovedQaRedis(redisUrl, redisToken)),
);
const environment = vercelEnv ?? process.env.NODE_ENV ?? "development";

const redis = isConfigured
  ? new Redis({
      token: redisToken!,
      url: redisUrl!,
    })
  : null;

function createLimiter(policy: RateLimitPolicy, requests: number, window: "1 m" | "10 m") {
  if (!redis) {
    return null;
  }

  return new Ratelimit({
    analytics: false,
    ephemeralCache: new Map<string, number>(),
    limiter: Ratelimit.slidingWindow(requests, window),
    prefix: `food-review:${environment}:${policy}`,
    redis,
    timeout: 2_000,
  });
}

const limiters: Record<RateLimitPolicy, Ratelimit | null> = {
  auth: createLimiter("auth", 10, "10 m"),
  like: createLimiter("like", 20, "1 m"),
  posts: createLimiter("posts", 60, "1 m"),
  report: createLimiter("report", 5, "10 m"),
  reviewCreate: createLimiter("reviewCreate", 5, "10 m"),
  reviewImageFinalize: createLimiter("reviewImageFinalize", 10, "10 m"),
  reviewImageUpload: createLimiter("reviewImageUpload", 5, "10 m"),
  reviewManage: createLimiter("reviewManage", 20, "10 m"),
  search: createLimiter("search", 30, "1 m"),
  withdrawal: createLimiter("withdrawal", 20, "10 m"),
};

function firstForwardedAddress(value: string | null) {
  return value?.split(",")[0]?.trim().slice(0, 128) || null;
}

export function getRequestIp(request: Request) {
  return (
    firstForwardedAddress(request.headers.get("x-vercel-forwarded-for")) ??
    firstForwardedAddress(request.headers.get("x-real-ip")) ??
    firstForwardedAddress(request.headers.get("x-forwarded-for")) ??
    "unknown"
  );
}

function unavailableResponse(
  policy: RateLimitPolicy,
  resultCode: "configuration_missing" | "timeout" | "request_failed",
) {
  recordSecurityEvent({
    eventCode: "rate_limit_store_unavailable",
    policy,
    resultCode,
  });

  return NextResponse.json(
    {
      success: false,
      data: null,
      message: "요청 보호 서비스를 일시적으로 사용할 수 없습니다.",
      code: "RATE_LIMIT_UNAVAILABLE",
    },
    {
      status: 503,
      headers: {
        "Cache-Control": "no-store",
      },
    },
  );
}

export async function enforceRateLimit({
  identifier,
  policy,
}: {
  identifier: string;
  policy: RateLimitPolicy;
}) {
  const limiter = limiters[policy];

  if (!limiter) {
    return failsClosed ? unavailableResponse(policy, "configuration_missing") : null;
  }

  try {
    const opaqueIdentifier = createRateLimitIdentifier(
      identifier,
      rateLimitIdentifierSecret!,
    );
    const result = await limiter.limit(opaqueIdentifier);

    if (result.reason === "timeout") {
      return unavailableResponse(policy, "timeout");
    }

    if (result.success) {
      return null;
    }

    const retryAfterSeconds = Math.max(1, Math.ceil((result.reset - Date.now()) / 1_000));

    return NextResponse.json(
      {
        success: false,
        data: null,
        message: "요청이 너무 많습니다. 잠시 후 다시 시도해 주세요.",
        code: "RATE_LIMIT_EXCEEDED",
      },
      {
        status: 429,
        headers: {
          "Cache-Control": "no-store",
          "Retry-After": String(retryAfterSeconds),
          "X-RateLimit-Limit": String(result.limit),
          "X-RateLimit-Remaining": String(result.remaining),
          "X-RateLimit-Reset": String(result.reset),
        },
      },
    );
  } catch {
    return failsClosed ? unavailableResponse(policy, "request_failed") : null;
  }
}
