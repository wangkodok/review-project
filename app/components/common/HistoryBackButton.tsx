"use client";

import { ArrowLeft } from "lucide-react";
import { useRouter } from "next/navigation";

export default function HistoryBackButton({ onBack }: { onBack?: () => void }) {
  const router = useRouter();

  return (
    <button 
      type="button" 
      aria-label="뒤로 가기" 
      className="grid size-14 place-items-center active:bg-neutral-100" 
      onClick={onBack ?? (() => router.back())} 
    >
      <ArrowLeft aria-hidden="true" size={24} strokeWidth={2} />
    </button>
  );
}