"use client";

/**
 * A project's YouTube button on the projects page. While an upload is sending or YouTube is processing
 * it, the label follows along (re-reading the upload: every 3 s while sending, every 20 s while
 * processing) and the page refreshes when the phase changes. Idle buttons don't poll.
 */
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

import { youTubeAction, youTubePagePath, type Stage, type UploadState } from "@/lib/projectStage";
import { uploadPhase, type UploadView } from "@/lib/uploadView";

const TONE_CLASS = { primary: "btn primary small", busy: "btn small busy", warn: "btn small warn", plain: "btn ghost small" } as const;

export const YouTubeCta = ({ project, stage, upload: initial }: { project: string; stage: Stage; upload: UploadState | null }) => {
  const router = useRouter();
  const [upload, setUpload] = useState(initial);
  const phase = upload ? uploadPhase({ status: upload.status, processing: upload.processing ?? null, processingReason: upload.processingReason ?? null }) : null;

  useEffect(() => setUpload(initial), [initial]);

  useEffect(() => {
    if (phase !== "sending" && phase !== "processing") return;
    const id = setInterval(async () => {
      const response = await fetch(`/api/projects/${encodeURIComponent(project)}/upload`, { cache: "no-store" }).catch(() => null);
      if (!response?.ok) return;
      const next = ((await response.json()) as { upload: UploadView | null }).upload;
      setUpload(next);
      if (!next || uploadPhase(next) !== phase) router.refresh();
    }, phase === "sending" ? 3000 : 20_000);
    return () => clearInterval(id);
  }, [phase, project, router]);

  const action = youTubeAction(stage, upload);
  if (!action) return null;
  return (
    <Link className={TONE_CLASS[action.tone]} href={youTubePagePath(project)}>
      {action.tone === "busy" && <span className="spinner small" aria-hidden />} {action.label}
    </Link>
  );
};
