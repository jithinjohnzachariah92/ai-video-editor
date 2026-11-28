import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";

import { YOUTUBE_ACCOUNT_PATH } from "@/lib/routes";

import "./globals.css";

export const metadata: Metadata = {
  title: "Creator Studio · AI Video Editor",
  description: "Local control room for the AI Video Editor agent",
};

const RootLayout = ({ children }: { children: ReactNode }) => (
  <html lang="en">
    <body>
      <header className="topbar">
        <span className="brand">Creator Studio</span>
        <nav className="nav">
          <Link href="/">Projects</Link>
          <Link href="/ideas">Ideas</Link>
          <Link href="/playbook">Playbook</Link>
          <Link href={YOUTUBE_ACCOUNT_PATH}>YouTube account</Link>
        </nav>
        <span className="muted">AI Video Editor · local</span>
      </header>
      <main className="page">{children}</main>
    </body>
  </html>
);

export default RootLayout;
