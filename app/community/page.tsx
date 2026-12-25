import Link from "next/link";
import { getServerSession } from "next-auth";
import { Search } from "lucide-react";

import CommunityList from "../components/community/CommunityList";
import Header_02 from "../components/Header_02";
import { authOptions } from "../lib/auth/options";

export default async function CommunityPage() {
  const session = await getServerSession(authOptions);

  return (
    <>
      {/* V2 수정 */}
      <Header_02 
        headerCSS={"sticky top-0 z-20 flex h-14 items-center justify-between bg-white border-b border-neutral-100 bg-white/95 pl-4 backdrop-blur"}
        title="리뷰" 
        right={
          <Link aria-label="게시 글 검색" className="flex h-14 w-14 items-center justify-center text-neutral-950" href="/community/search">
            <Search aria-hidden="true" size={24} />
          </Link>
        }
      />

      {/* 리뷰 목록 */}
      <CommunityList isAuthenticated={Boolean(session?.user?.id)} />
    </>
  )
}
