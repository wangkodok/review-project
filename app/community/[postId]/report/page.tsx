import { getServerSession } from "next-auth";
import LoginOptions from "@/app/components/auth/LoginOptions";
import ReviewReportForm from "@/app/components/community/ReviewReportForm";
import { parseReviewReportSource } from "@/app/components/community/reviewReportClient";
import { authOptions } from "@/app/lib/auth/options";
import Header_02 from "@/app/components/Header_02";
import HistoryBackButton from "@/app/components/common/HistoryBackButton";

export default async function ReviewReportPage({
  params,
  searchParams,
}: {
  params: Promise<{ postId: string }>;
  searchParams: Promise<{ from?: string | string[] }>;
}) {
  const { postId } = await params;
  const { from } = await searchParams;
  const session = await getServerSession(authOptions);
  const source = parseReviewReportSource(from);

  if (!session?.user?.id) {
    const callbackUrl = `/community/${postId}/report${source ? `?from=${source}` : ""}`;

    return (
      <section className="space-y-5">
        {/* 로그인하고 신고 화면 URL 주소 복사 후 로그아웃하고 복사한 URL 붙여 넣어서 이동하면 나온다. */}
        <Header_02 
          title="신고하기" 
          headerCSS="grid h-14 grid-cols-[56px_minmax(0,1fr)_56px] items-center border-b border-[#dbdbdb] bg-white" 
          h1CSS="truncate text-center" 
          left={<HistoryBackButton />} 
        />

        <div className="border border-neutral-200 bg-white p-6 text-center">
          <p className="text-sm font-semibold text-neutral-950">로그인이 필요합니다.</p>
          <p className="mt-2 text-sm leading-6 text-neutral-500">
            로그인 후 리뷰를 신고할 수 있습니다.
          </p>
        </div>
        <LoginOptions callbackUrl={callbackUrl} />
      </section>
    );
  }

  return <ReviewReportForm postId={postId} source={source} />;
}
