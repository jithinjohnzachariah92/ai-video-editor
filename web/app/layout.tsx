import type { Metadata } from "next";
import type { ReactNode } from "react";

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
        <span className="muted">AI Video Editor · local</span>
      </header>
      <main className="page">{children}</main>
    </body>
  </html>
);

export default RootLayout;
