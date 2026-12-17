"use client";

/** The studio's left sidebar: whose channel this is, and the studio's sections (the current one marked). */
import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";

import { AccountIcon, AnalyticsIcon, ContentIcon, IdeasIcon, PlatformIcon, PlaybookIcon } from "@/components/icons";
import { YOUTUBE_ACCOUNT_PATH } from "@/lib/routes";

export interface SidebarChannel {
  title: string;
  thumbnail: string | null;
}

const SECTIONS: { href: string; label: string; icon: ReactNode; match: (path: string) => boolean }[] = [
  { href: "/", label: "Content", icon: <ContentIcon />, match: (p) => p === "/" || p.startsWith("/projects") },
  { href: "/analytics", label: "Analytics", icon: <AnalyticsIcon />, match: (p) => p.startsWith("/analytics") },
  { href: "/ideas", label: "Ideas", icon: <IdeasIcon />, match: (p) => p.startsWith("/ideas") },
  { href: "/playbook", label: "Playbook", icon: <PlaybookIcon />, match: (p) => p.startsWith("/playbook") },
  { href: "/platform", label: "Platform", icon: <PlatformIcon />, match: (p) => p.startsWith("/platform") },
  { href: YOUTUBE_ACCOUNT_PATH, label: "YouTube account", icon: <AccountIcon />, match: (p) => p.startsWith(YOUTUBE_ACCOUNT_PATH) },
];

export const Sidebar = ({ channel }: { channel: SidebarChannel | null }) => {
  const path = usePathname();
  return (
    <aside className="sidebar">
      <Link href={YOUTUBE_ACCOUNT_PATH} className="channel">
        {channel?.thumbnail
          // the channel's own avatar, served by YouTube
          ? <img className="channel-avatar" src={channel.thumbnail} alt="" referrerPolicy="no-referrer" />
          : <span className="channel-avatar channel-avatar-empty"><AccountIcon /></span>}
        <span className="channel-label">{channel ? "Your channel" : "No channel connected"}</span>
        <span className="channel-name">{channel ? channel.title : "Connect YouTube"}</span>
      </Link>
      <nav className="sections">
        {SECTIONS.map((s) => (
          <Link key={s.href} href={s.href} className={`section ${s.match(path) ? "section-active" : ""}`}>
            {s.icon}<span>{s.label}</span>
          </Link>
        ))}
      </nav>
    </aside>
  );
};
