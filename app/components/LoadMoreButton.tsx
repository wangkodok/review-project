import { ChevronDown } from "lucide-react";

type LoadMoreButtonProps = {
  isLoading: boolean;
  isError?: boolean;
  disabled?: boolean;
  onClick: () => void;
};

export default function LoadMoreButton({
  isLoading,
  isError = false,
  disabled = false,
  onClick,
}: LoadMoreButtonProps) {
  const label = isLoading ? "불러오는 중..." : isError ? "다시 시도" : "더 보기";

  return (
    <button
      type="button"
      disabled={isLoading || disabled}
      onClick={onClick}
      className="flex h-14 w-full cursor-pointer items-center justify-center gap-2 rounded-lg bg-[#f3f4f5] text-[#1A1C20]"
    >
      <span>{label}</span>
      {!isLoading && !isError && (
        <ChevronDown aria-hidden="true" size={24} strokeWidth={1} />
      )}
    </button>
  );
}