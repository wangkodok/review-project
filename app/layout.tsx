import type { Metadata } from "next";
import "pretendard/dist/web/variable/pretendardvariable-dynamic-subset.css";
import "./globals.css";
import Header from "./components/layout/Header";
import BottomTab from "./components/layout/BottomTab";
import BottomTab_02 from "./components/BottomTab_02";
import QueryProvider from "./components/providers/QueryProvider";
import AnalyticsObserver from "./components/analytics/AnalyticsObserver";
import OperatorQaObserver from "./components/analytics/OperatorQaObserver";
import { isOperatorQaEnabled } from "./lib/analytics/operatorQa";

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
  const operatorQaEnabled = isOperatorQaEnabled({ nodeEnv: process.env.NODE_ENV,
    deploymentEnv: process.env.VERCEL_ENV, flag: process.env.POSTHOG_OPERATOR_QA_ENABLED });
  return (
    <html lang="ko">
      <body>
        {operatorQaEnabled ? <OperatorQaObserver /> : <AnalyticsObserver
          projectToken={process.env.NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN}
          host={process.env.NEXT_PUBLIC_POSTHOG_HOST}
          analyticsFlag={process.env.NEXT_PUBLIC_POSTHOG_ANALYTICS_ENABLED}
          replayFlag={process.env.NEXT_PUBLIC_POSTHOG_REPLAY_ENABLED}
          deploymentEnv={process.env.VERCEL_ENV}
          nodeEnv={process.env.NODE_ENV}
        />}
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
