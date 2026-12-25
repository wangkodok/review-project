"use client";

import { ReactNode } from "react";

type PageHeaderProps = {
  left?: ReactNode, 
  title?: string, 
  right?: ReactNode,
  headerCSS?: string,
  h1CSS?: string,
}

export default function Header_02({left, title, right, headerCSS, h1CSS}: PageHeaderProps) {
  return (
    <header className={headerCSS}>
      {/* {left ? <>{left}</> : null} */}
      {left}

      {title ? (
        <h1 className={`text-xl font-bold tracking-[-0.01em] text-[#1A1C20] ${h1CSS ?? ""}`}>
          {title}
        </h1>
      ) : (
        <span aria-hidden="true" />
      )}

      {/* {right ? <>{right}</> : null} */}
      {right}
    </header>
  )
};
