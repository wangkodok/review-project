import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import LoginOptions from "./LoginOptions";
import Header_02 from "../Header_02";

export default function GuestLoginScreen({
  showPolicyLinks = false,
}: {
  showPolicyLinks?: boolean;
}) {
  return (
    <section className="guest-login-screen fixed inset-y-0 left-1/2 z-30 w-full max-w-[var(--app-frame-max-width)] -translate-x-1/2 overflow-y-auto bg-white px-4">
      <Header_02 
        headerCSS="-mx-4 flex h-14 items-center" 
        left={
          <Link 
            aria-label="커뮤니티로 이동" 
            className="flex h-14 w-14 items-center justify-center text-[#121212] active:bg-neutral-100" 
            href="/community" 
          >
            <ArrowLeft aria-hidden="true" size={21} strokeWidth={1.5} />
          </Link>
        }
      />

      <div className="pt-[18px]">
        <h1 className="text-[28px] font-bold leading-9 text-[#121212]">
          오늘의 한 끼, 
          <br />
          좋은 선택이 될 수 있어요.
        </h1>
        <p className="mt-5 text-[17px] leading-[25px] text-[#121212]">
          다른 소비자에게 
          <br />
          내가 느낀 좋았던 점과 아쉬웠던 점을 
          <br />
          익명으로 편하게 남겨보세요.
        </p>
        <LoginOptions
          className="mt-9"
          showPolicyLinks={showPolicyLinks}
          variant="my-guest"
        />
      </div>
    </section>
  );
}
