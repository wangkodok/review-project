import sharp from "sharp";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const boundaries = vi.hoisted(() => ({
  rpc: vi.fn(),
  from: vi.fn(),
  temp: new Map<string, Uint8Array>(),
  media: new Map<string, Uint8Array>(),
  upload: null as { key: string; contentType: string } | null,
}));

vi.mock("server-only", () => ({}));
vi.mock("next-auth", () => ({
  getServerSession: async () => ({ user: { id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa" } }),
}));
vi.mock("@/app/lib/auth/options", () => ({ authOptions: {} }));
vi.mock("@/app/lib/security/rateLimit", () => ({ enforceRateLimit: async () => null }));
vi.mock("@/app/lib/security/securityEvent", () => ({ recordSecurityEvent: vi.fn() }));
vi.mock("@/app/lib/observability/report", () => ({
  observeServerOperation: (_operation: string, run: () => Promise<unknown>) => run(),
  reportServerError: vi.fn(),
}));
vi.mock("@/app/lib/supabase/server", () => ({
  createSupabaseServerClient: () => ({ rpc: boundaries.rpc, from: boundaries.from }),
}));
vi.mock("@/app/lib/reviewImages/storage", () => {
  class ReviewImageTempObjectNotFoundError extends Error {}

  function readTemp(key: string) {
    const body = boundaries.temp.get(key);
    if (!body) throw new ReviewImageTempObjectNotFoundError();
    return body;
  }

  return {
    ReviewImageTempObjectNotFoundError,
    createReviewImageTempUploadUrl: async (upload: { key: string; contentType: string }) => {
      boundaries.upload = upload;
      return "https://uploads.example.invalid/qa-upload";
    },
    headReviewImageTempObject: async (key: string) => ({ byteSize: readTemp(key).byteLength }),
    readReviewImageTempObject: async (key: string) => readTemp(key),
    putReviewImageObject: async (input: { bucket: string; key: string; body: Uint8Array }) => {
      if (input.bucket !== "public") throw new Error("Unexpected storage destination");
      boundaries.media.set(input.key, input.body);
    },
    deleteReviewImageObject: async (bucket: string, key: string) => {
      if (bucket !== "temp") throw new Error("Unexpected storage destination");
      boundaries.temp.delete(key);
    },
    deleteReviewImageObjectsBestEffort: async (keys: { temp: string; detail: string; thumbnail: string }) => {
      boundaries.temp.delete(keys.temp);
      boundaries.media.delete(keys.detail);
      boundaries.media.delete(keys.thumbnail);
    },
  };
});

import { POST as finalizeUpload } from "@/app/api/review-images/[imageId]/finalize/route";
import { POST as reserveUpload } from "@/app/api/review-images/upload-slot/route";
import { getPostDetail } from "@/app/lib/posts/service";
import { uploadReviewImage } from "@/app/lib/reviewImages/clientUpload";
import { POST as createReview } from "./route";

const APP_ORIGIN = "https://app.example.invalid";
const MEDIA_ORIGIN = "https://media.example.invalid";
const POST_ID = "55555555-5555-4555-8555-555555555555";
const CATEGORY_ID = "22222222-2222-4222-8222-222222222222";
const REGION_ID = "11111111-1111-4111-8111-111111111111";
const FIXTURE_TIME = "2026-01-01T00:00:00.000Z";

type RpcParameters = Record<string, unknown>;
type ImageRow = {
  id: unknown;
  owner: unknown;
  postId: string | null;
  status: "uploading" | "processing" | "ready" | "attached" | "delete_pending";
  temp_object_key: unknown;
  detail_object_key: unknown;
  thumbnail_object_key: unknown;
  expected_temp_byte_size: unknown;
  declared_source_mime_type: unknown;
  source_mime_type: unknown;
  width: unknown;
  height: unknown;
  detail_byte_size: unknown;
  thumbnail_byte_size: unknown;
};

// Only the DB and storage boundaries persist test state; routes and image processing are real.
function createFixtureDatabase() {
  let image: ImageRow | null = null;
  let post: RpcParameters | null = null;
  const result = (data: unknown) => ({ data, error: null });
  const postResult = (outcome: string, postId: string | null = null) =>
    result([{ result: outcome, post_id: postId, updated_at: postId ? FIXTURE_TIME : null }]);

  function rpc(name: string, args: RpcParameters) {
    if (name === "reserve_review_image_direct_upload_atomic") {
      if (image || typeof args.p_expected_temp_byte_size !== "number") {
        return result([{ result: "invalid_input" }]);
      }
      image = {
        id: args.p_image_id, owner: args.p_owner_user_id, postId: null, status: "uploading",
        temp_object_key: args.p_temp_object_key,
        detail_object_key: args.p_detail_object_key,
        thumbnail_object_key: args.p_thumbnail_object_key,
        expected_temp_byte_size: args.p_expected_temp_byte_size,
        declared_source_mime_type: args.p_declared_source_mime_type,
        source_mime_type: null, width: null, height: null,
        detail_byte_size: null, thumbnail_byte_size: null,
      };
      return result([{
        result: "ok", image_id: image.id, reserved_byte_size: args.p_expected_temp_byte_size + 1_100_000,
      }]);
    }

    if (name === "create_review_post_with_image_atomic") {
      if (args.p_image_id !== null) {
        if (!image || image.id !== args.p_image_id) return postResult("image_not_found");
        if (image.owner !== args.p_user_id) return postResult("image_forbidden");
        if (image.status !== "ready") return postResult("image_invalid_state");
        image.status = "attached";
        image.postId = POST_ID;
      }
      post = args;
      return postResult("ok", POST_ID);
    }

    if (!image || image.id !== args.p_image_id || image.owner !== args.p_owner_user_id) {
      throw new Error(`Unmatched fixture image for ${name}`);
    }
    switch (name) {
      case "get_review_image_direct_upload_context":
        return result([{ result: "ok", ...image }]);
      case "claim_review_image_temp_upload_atomic":
        if (image.status !== "uploading") return result("invalid_state");
        if (image.expected_temp_byte_size !== args.p_temp_byte_size) return result("size_mismatch");
        image.status = "processing";
        return result("ok");
      case "complete_review_image_direct_upload_atomic":
        if (image.status !== "processing") return result("invalid_state");
        if (image.detail_object_key !== args.p_detail_object_key ||
            image.thumbnail_object_key !== args.p_thumbnail_object_key) {
          return result("object_key_mismatch");
        }
        Object.assign(image, {
          status: "ready", temp_object_key: null,
          source_mime_type: args.p_source_mime_type,
          width: args.p_width, height: args.p_height,
          detail_byte_size: args.p_detail_byte_size, thumbnail_byte_size: args.p_thumbnail_byte_size,
        });
        return result("ok");
      case "queue_review_image_cleanup_atomic":
        image.status = "delete_pending";
        return result("ok");
      default:
        throw new Error(`Unexpected fixture RPC: ${name}`);
    }
  }

  function from(table: string) {
    if (table !== "posts") throw new Error(`Unexpected fixture table: ${table}`);
    return {
      select: (projection: string) => ({
        eq: (column: string, id: string) => ({
          async maybeSingle() {
            if (column !== "id" || id !== POST_ID || !post) return result(null);
            return result({
              id: POST_ID, user_id: post.p_user_id, category_id: post.p_category_id,
              region_id: post.p_region_id, store_name: post.p_store_name, title: post.p_title,
              content: post.p_content, menu_name: post.p_menu_name, good_points: post.p_good_points,
              bad_points: post.p_bad_points, overall_review: post.p_overall_review,
              view_count: 0, like_count: 0, created_at: FIXTURE_TIME, updated_at: FIXTURE_TIME,
              author: { anonymous_id: "qa-fixture-author" },
              category: { id: CATEGORY_ID, name: "QA Category", slug: "qa-category", is_active: true },
              region: { id: REGION_ID, name: "QA Region", slug: "qa-region", is_active: true },
              image: projection.includes("image:review_images!") && image?.postId === id ? [image] : [],
            });
          },
        }),
      }),
    };
  }

  return { rpc, from, get imageStatus() { return image?.status; } };
}

const blockedFetch = vi.fn(async () => { throw new Error("Network is not allowed in this fixture"); });

function createFixtureTransport() {
  let finalizeStatus: number | undefined;
  const fetchImpl: typeof fetch = async (input, init) => {
    if (typeof input !== "string") throw new Error("Expected a fixture URL");
    const url = new URL(input, APP_ORIGIN);
    const request = new Request(url, init);
    if (url.href === `${APP_ORIGIN}/api/review-images/upload-slot` && request.method === "POST") {
      return reserveUpload(request);
    }
    if (url.href === "https://uploads.example.invalid/qa-upload" && request.method === "PUT") {
      const upload = boundaries.upload;
      if (!upload || request.headers.get("Content-Type") !== upload.contentType) {
        throw new Error("Unexpected fixture upload");
      }
      boundaries.temp.set(upload.key, new Uint8Array(await request.arrayBuffer()));
      return new Response(null, { status: 200 });
    }
    const finalize = /^\/api\/review-images\/([\da-f-]{36})\/finalize$/.exec(url.pathname);
    if (url.origin === APP_ORIGIN && !url.search && !url.hash && finalize && request.method === "POST") {
      const response = await finalizeUpload(request, { params: Promise.resolve({ imageId: finalize[1] }) });
      finalizeStatus = response.status;
      return response;
    }
    throw new Error(`Unexpected fixture request: ${request.method} ${url.pathname}`);
  };
  return { fetchImpl, get finalizeStatus() { return finalizeStatus; } };
}

function submitReview(imageId?: string) {
  return createReview(new Request(`${APP_ORIGIN}/api/posts`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      storeName: "Synthetic Cafe", menuName: "Test Menu", categoryId: CATEGORY_ID,
      regionId: REGION_ID, goodPoints: ["tasty"], badPoints: ["long_wait_time"], overallReview: null, imageId,
    }),
  }));
}

describe("offline review write flow", () => {
  let database: ReturnType<typeof createFixtureDatabase>;

  beforeEach(() => {
    if (process.env.REVIEW_WRITE_REQUIRE_OFFLINE === "1") {
      expect(process.permission?.has("net")).toBe(false);
    }
    database = createFixtureDatabase();
    boundaries.rpc.mockImplementation(database.rpc);
    boundaries.from.mockImplementation(database.from);
    boundaries.upload = null;
    boundaries.temp.clear();
    boundaries.media.clear();
    blockedFetch.mockClear();
    vi.stubGlobal("fetch", blockedFetch);
    vi.stubEnv("REVIEW_IMAGE_UPLOAD_ENABLED", "true");
    vi.stubEnv("REVIEW_IMAGE_PUBLIC_BASE_URL", MEDIA_ORIGIN);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    expect(blockedFetch).not.toHaveBeenCalled();
  });

  it("reads back a text-only review with no image", async () => {
    const response = await submitReview();
    expect(response.status).toBe(201);
    expect(await response.json()).toMatchObject({ success: true, data: { post: { id: POST_ID } } });
    expect(await getPostDetail(POST_ID)).toMatchObject({ storeName: "Synthetic Cafe", image: null });
    expect(boundaries.media.size).toBe(0);
  });

  it("processes a synthetic PNG and reads back the attached image on the saved review", async () => {
    const png = await sharp({ create: {
      width: 640, height: 480, channels: 3, background: "#197a72",
    } }).png().toBuffer();
    const transport = createFixtureTransport();
    const ready = await uploadReviewImage({
      blob: new Blob([Uint8Array.from(png)], { type: "image/png" }),
      mimeType: "image/png",
      optimized: false,
    }, { fetchImpl: transport.fetchImpl, retryDelaysMs: [] });
    expect(transport.finalizeStatus).toBe(200);
    expect(boundaries.temp.size).toBe(0);

    const response = await submitReview(ready.imageId);
    expect(response.status).toBe(201);
    expect(await response.json()).toMatchObject({ success: true, data: { post: { id: POST_ID } } });

    const detail = `detail/${ready.imageId}/image.webp`;
    const thumbnail = `thumbnail/${ready.imageId}/image.webp`;
    expect(await getPostDetail(POST_ID)).toMatchObject({
      storeName: "Synthetic Cafe",
      image: { detailUrl: `${MEDIA_ORIGIN}/${detail}`, thumbnailUrl: `${MEDIA_ORIGIN}/${thumbnail}` },
    });
    expect([...boundaries.media.keys()].sort()).toEqual([detail, thumbnail]);
    expect(await sharp(boundaries.media.get(detail)).metadata()).toMatchObject({ format: "webp", width: 640, height: 480 });
    expect(await sharp(boundaries.media.get(thumbnail)).metadata()).toMatchObject({ format: "webp", width: 320, height: 320 });
  });

  it("cleans up a corrupt image and rejects a review submitted with its unready ID", async () => {
    const transport = createFixtureTransport();
    const reservedIds: string[] = [];
    await expect(uploadReviewImage({
      blob: new Blob(["not an image"], { type: "image/png" }),
      mimeType: "image/png",
      optimized: false,
    }, {
      fetchImpl: transport.fetchImpl, retryDelaysMs: [], onReserved: (id) => { reservedIds.push(id); },
    })).rejects.toMatchObject({ code: "FINALIZE_FAILED" });
    expect(transport.finalizeStatus).toBe(422);
    expect(reservedIds).toHaveLength(1);
    expect(boundaries.temp.size).toBe(0);
    expect(boundaries.media.size).toBe(0);
    expect(database.imageStatus).toBe("delete_pending");

    const response = await submitReview(reservedIds[0]);
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ success: false, code: "INVALID_REVIEW_IMAGE" });
    expect(await getPostDetail(POST_ID)).toBeNull();
  });
});
