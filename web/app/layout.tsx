import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";

import { PlusIcon, SearchIcon, StudioMark } from "@/components/icons";
import { Sidebar, type SidebarChannel } from "@/components/Sidebar";
import { connectionStatus } from "@/server/youtube/youtubeService";

import "./globals.css";

export const metadata: Metadata = {
  title: "Creator Studio · AI Video Editor",
  description: "Local control room for the AI Video Editor agent",
};

// the sidebar shows the connected channel: read per request (cached on the server for a few minutes)
export const dynamic = "force-dynamic";

const channelForSidebar = async (): Promise<SidebarChannel | null> => {
  try {
    const status = await connectionStatus();
    return status.channel ? { title: status.channel.title, thumbnail: status.channel.thumbnail } : null;
  } catch {
    return null; // the sidebar never takes a page down
  }
};

const RootLayout = async ({ children }: { children: ReactNode }) => (
  <html lang="en">
    <body>
      <header className="topbar">
        <Link href="/" className="brand"><StudioMark /><span>Creator Studio</span></Link>
        <form className="search" action="/" role="search">
          <SearchIcon />
          <input name="q" type="search" placeholder="Search your projects" aria-label="Search your projects" />
        </form>
        <div className="topbar-actions">
          <Link href="/ideas" className="btn">Ideas from footage</Link>
          <Link href="/?new=1" className="btn"><PlusIcon /> Create</Link>
        </div>
      </header>
      <div className="shell">
        <Sidebar channel={await channelForSidebar()} />
        <main className="page">{children}</main>
      </div>
    </body>
  </html>
);

export default RootLayout;
