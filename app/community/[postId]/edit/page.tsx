import { getServerSession } from "next-auth";
import Link from "next/link";
import LoginOptions from "@/app/components/auth/LoginOptions";
import PostForm from "@/app/components/community/PostForm";
import { authOptions } from "@/app/lib/auth/options";
import { getPostForEdit } from "@/app/lib/posts/service";
import { isReviewImageUploadEnabled } from "@/app/lib/reviewImages/config";
import HistoryBackButton from "@/app/components/common/HistoryBackButton";
import Header_02 from "@/app/components/Header_02";

type EditPostPageProps = {
  params: Promise<{
    postId: string;
  }>;
  searchParams: Promise<{
    from?: string | string[];
  }>;
};

export default async function EditPostPage({ params, searchParams }: EditPostPageProps) {
  const { postId } = await params;
  const { from } = await searchParams;
  const session = await getServerSession(authOptions);
  const returnSource = from === "my-posts" || from === "community" ? from : undefined;

  const unavailableHeader = (
    <Header_02
      title="리뷰 수정"
      headerCSS="grid h-14 grid-cols-[56px_minmax(0,1fr)_56px] items-center border-b border-neutral-200 bg-white"
      h1CSS="truncate text-center"
      left={<HistoryBackButton />}
    />
  );

  if (!session?.user?.id) {
    return (
      <section className="space-y-5">
        {unavailableHeader}
        <div className="rounded-lg border border-neutral-200 bg-white p-6 text-center">
          <p className="text-sm font-semibold text-neutral-950">로그인이 필요합니다.</p>
          <p className="mt-2 text-sm leading-6 text-neutral-500">
            로그인 후 게시글을 수정할 수 있습니다.
          </p>
        </div>
        <LoginOptions />
      </section>
    );
  }

  const post = await getPostForEdit(postId);

  if (!post) {
    return (
      <section className="space-y-5">
        {unavailableHeader}
        <div className="rounded-lg border border-neutral-200 bg-white p-6 text-center">
          <p className="text-sm font-semibold text-neutral-950">
            존재하지 않는 게시글입니다.
          </p>
          <Link
            className="mt-4 inline-flex h-10 items-center justify-center rounded-lg bg-neutral-950 px-4 text-sm font-semibold text-white"
            href="/community"
          >
            목록으로 이동
          </Link>
        </div>
      </section>
    );
  }

  if (post.user_id !== session.user.id) {
    return (
      <section className="space-y-5">
        {unavailableHeader}
        <div className="rounded-lg border border-neutral-200 bg-white p-6 text-center">
          <p className="text-sm font-semibold text-neutral-950">수정 권한이 없습니다.</p>
          <Link
            className="mt-4 inline-flex h-10 items-center justify-center rounded-lg bg-neutral-950 px-4 text-sm font-semibold text-white"
            href={`/community/${post.id}`}
          >
            게시글로 이동
          </Link>
        </div>
      </section>
    );
  }

  const currentCategory = Array.isArray(post.category) ? post.category[0] : post.category;
  const currentRegion = Array.isArray(post.region) ? post.region[0] : post.region;

  return (
    <PostForm
      imageUploadEnabled={isReviewImageUploadEnabled()}
      initialImage={post.image}
      initialCategoryId={post.requiresCategorySelection ? "" : (currentCategory?.id ?? "")}
      initialCategoryName={post.requiresCategorySelection ? "" : (currentCategory?.name ?? "")}
      initialBadPoints={post.bad_points ?? []}
      initialGoodPoints={post.good_points ?? []}
      initialMenuName={post.menu_name ?? post.title}
      initialOverallReview={post.overall_review}
      initialRegionId={post.requiresRegionSelection ? "" : (currentRegion?.id ?? "")}
      initialRegionName={post.requiresRegionSelection ? "" : (currentRegion?.name ?? "")}
      initialStoreName={post.store_name}
      initialUpdatedAt={post.updated_at}
      mode="edit"
      postId={post.id}
      requiresCategorySelection={post.requiresCategorySelection}
      requiresRegionSelection={post.requiresRegionSelection}
      returnSource={returnSource}
    />
  );
}
