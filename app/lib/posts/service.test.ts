import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  from: vi.fn(),
  select: vi.fn(),
  eq: vi.fn(),
  or: vi.fn(),
  order: vi.fn(),
  range: vi.fn(),
  maybeSingle: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("../supabase/server", () => ({
  createSupabaseServerClient: () => ({ from: mocks.from }),
}));

import { getPostDetail, getPosts } from "./service";

describe("getPosts", () => {
  beforeEach(() => {
    vi.clearAllMocks();

    const query = {
      select: mocks.select,
      eq: mocks.eq,
      or: mocks.or,
      order: mocks.order,
      range: mocks.range,
    };

    mocks.from.mockReturnValue(query);
    mocks.select.mockReturnValue(query);
    mocks.eq.mockReturnValue(query);
    mocks.or.mockReturnValue(query);
    mocks.order.mockReturnValue(query);
    mocks.range.mockResolvedValue({ data: [], error: null, count: 0 });
  });

  it("filters and counts posts through an attached image inner relation", async () => {
    await getPosts({
      page: 1,
      limit: 10,
      search: "",
      sort: "latest",
      withImage: true,
    });

    expect(mocks.select).toHaveBeenCalledWith(
      expect.stringContaining(
        "image:review_images!review_images_post_id_fkey!inner",
      ),
      { count: "exact" },
    );
    expect(mocks.eq).toHaveBeenCalledWith("review_images.status", "attached");
  });
});

describe("getPostDetail", () => {
  it("measures the existing Supabase lookup once without changing a found guest review", async () => {
    vi.clearAllMocks();
    const order: string[] = [];
    const query = { select: mocks.select, eq: mocks.eq, maybeSingle: mocks.maybeSingle };
    mocks.from.mockReturnValue(query);
    mocks.select.mockReturnValue(query);
    mocks.eq.mockReturnValue(query);
    const postId = "33333333-3333-4333-8333-333333333333";
    mocks.maybeSingle.mockImplementation(async () => {
      order.push("query");
      return {
        data: {
          id: postId, user_id: "fixture-author", category_id: "fixture-category", region_id: "fixture-region",
          store_name: "Test store", title: "Test review", content: "Synthetic review", menu_name: "Test menu",
          good_points: [], bad_points: [], overall_review: null, view_count: 5, like_count: 2,
          created_at: "2026-11-27T00:00:00Z", updated_at: "2026-11-27T00:00:00Z",
          author: { anonymous_id: "fixture-display" }, category: null, region: null, image: null,
        },
        error: null,
      };
    });

    const original = await getPostDetail(postId);
    expect(original).toMatchObject({ id: postId, title: "Test review", isLiked: false, viewCount: 5 });
    expect(mocks.maybeSingle).toHaveBeenCalledTimes(1);
    vi.clearAllMocks();
    order.length = 0;
    const result = await getPostDetail(postId, undefined, {
      async measure<T>(phase: string, run: () => PromiseLike<T>): Promise<T> {
        order.push(phase);
        const result = await run();
        order.push("completed");
        return result;
      },
    });

    expect(result).toEqual(original);
    expect(order).toEqual(["supabaseLookupMs", "query", "completed"]);
    expect(mocks.from).toHaveBeenCalledExactlyOnceWith("posts");
    expect(mocks.eq).toHaveBeenCalledExactlyOnceWith("id", postId);
    expect(mocks.maybeSingle).toHaveBeenCalledTimes(1);
  });
});
