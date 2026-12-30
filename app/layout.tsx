import type { Metadata } from "next";
import "pretendard/dist/web/variable/pretendardvariable-dynamic-subset.css";
import "./globals.css";
import Header from "./components/layout/Header";
import BottomTab from "./components/layout/BottomTab";
import BottomTab_02 from "./components/BottomTab_02";
import QueryProvider from "./components/providers/QueryProvider";

export const metadata: Metadata = {
  metadataBase: new URL("https://www.sseullae.com"),
  title: "쓸래? 리뷰 길게 쓰지 않아도 괜찮아요.",
  description: "간편하게 선택하고, 내가 먹었던 메뉴를 공유해 보세요. 나의 경험이 누군가의 선택에 도움이 돼요.",
  openGraph: {
    title: "쓸래? 리뷰 길게 쓰지 않아도 괜찮아요.",
    description: "간편하게 선택하고, 내가 먹었던 메뉴를 공유해 보세요. 나의 경험이 누군가의 선택에 도움이 돼요.",
    url: "/",
    siteName: "쓸래? 리뷰 길게 쓰지 않아도 괜찮아요.",
    locale: "ko_KR",
    type: "website",
    images: [
      {
        url: "/og-image.jpg",
        width: 1200,
        height: 630,
        alt: "쓸래? 리뷰 길게 쓰지 않아도 괜찮아요.",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: "쓸래? 리뷰 길게 쓰지 않아도 괜찮아요.",
    description: "간편하게 선택하고, 내가 먹었던 메뉴를 공유해 보세요. 나의 경험이 누군가의 선택에 도움이 돼요.",
    images: ["/og-image.jpg"],
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="ko">
      <body>
        <QueryProvider>
          <div className={`app-shell mx-auto flex min-h-dvh w-[${480}px] max-w-full flex-col`}>
            {children}
            <BottomTab_02 />
          </div>
        </QueryProvider>
      </body>
    </html>
  );
}
