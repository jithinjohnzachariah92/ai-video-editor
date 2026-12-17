/** Simple line icons drawn for the studio (24 px grid, currentColor). */
import type { ReactNode, SVGProps } from "react";

const Icon = ({ children, ...props }: SVGProps<SVGSVGElement> & { children: ReactNode }) => (
  <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.8"
    strokeLinecap="round" strokeLinejoin="round" aria-hidden {...props}>{children}</svg>
);

export const ContentIcon = () => <Icon><rect x="3" y="5" width="18" height="14" rx="2" /><path d="M10 9.5v5l4.5-2.5z" /></Icon>;
export const IdeasIcon = () => <Icon><path d="M9 18h6M10 21h4M12 3a6 6 0 0 0-3.5 10.9c.6.5 1 1.2 1 2.1h5c0-.9.4-1.6 1-2.1A6 6 0 0 0 12 3z" /></Icon>;
export const PlaybookIcon = () => <Icon><path d="M5 4h11a3 3 0 0 1 3 3v13H8a3 3 0 0 1-3-3z" /><path d="M5 17a3 3 0 0 1 3-3h11M9 8h6" /></Icon>;
export const AccountIcon = () => <Icon><circle cx="12" cy="9" r="3.5" /><path d="M5 20a7 7 0 0 1 14 0" /><circle cx="12" cy="12" r="10" /></Icon>;
export const AnalyticsIcon = () => <Icon><path d="M4 20V10M10 20V4M16 20v-7M22 20H2" /></Icon>;
/** A pulse line: how the studio itself is running. */
export const PlatformIcon = () => <Icon><path d="M2 12h4l3-7 4 14 3-7h6" /></Icon>;
export const EditIcon = () => <Icon><path d="M4 20h4L19 9l-4-4L4 16z" /><path d="M13.5 6.5l4 4" /></Icon>;
export const PublishIcon = () => <Icon><rect x="3" y="5" width="18" height="14" rx="2" /><path d="M12 15V9M9 11.5L12 8.5l3 3" /></Icon>;
export const ExternalIcon = () => <Icon><path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5" /></Icon>;
export const MoreIcon = () => <Icon><circle cx="12" cy="5" r="1" /><circle cx="12" cy="12" r="1" /><circle cx="12" cy="19" r="1" /></Icon>;
export const SearchIcon = () => <Icon><circle cx="11" cy="11" r="6.5" /><path d="M20 20l-4.2-4.2" /></Icon>;
export const PlusIcon = () => <Icon><path d="M12 5v14M5 12h14" /></Icon>;
export const StudioMark = () => (
  <svg viewBox="0 0 24 24" width="26" height="26" aria-hidden>
    <rect x="2" y="4" width="20" height="16" rx="4" fill="var(--accent)" />
    <path d="M7 15.5l3-4 2.2 2.6 1.8-2.1 3 3.5z" fill="#0f0f0f" />
    <circle cx="9" cy="8.8" r="1.4" fill="#0f0f0f" />
  </svg>
);
