"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";

export default function BottomTab_02() {
  const pathname = usePathname();
  const showBottomTab = pathname === "/community" || pathname === "/my";
  if (!showBottomTab) {
    return null;
  }

  return (
    <nav className="sticky bottom-0 z-20 mt-auto border-t border-[#dbdbdb] bg-white">
      <ul className="flex">
        <li className="w-1/2">
          <Link 
            href="/community" 
            className="flex flex-col items-center justify-center py-1" 
            aria-current={pathname === "/community" ? "page" : undefined}
          >
            <Image 
              src={pathname === "/community" ? "/icons/bottom-tab/community-active.svg" : "/icons/bottom-tab/community-inactive.svg"} 
              width={24} 
              height={24} 
              alt=""
            />
            <span>커뮤니티</span>
          </Link>
        </li>
        <li className="w-1/2">
          <Link 
            href="/my" 
            className="flex flex-col items-center justify-center py-1" 
            aria-current={pathname === "/my" ? "page" : undefined} 
          >
            <Image 
              src={pathname === "/my" ? "/icons/bottom-tab/my-active.svg" : "/icons/bottom-tab/my-inactive.svg"} 
              width={24} 
              height={24} 
              alt=""
            />
            <span>내 정보</span>
          </Link>
        </li>
      </ul>
    </nav>
  );
}
