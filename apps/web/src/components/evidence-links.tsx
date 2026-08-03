"use client";

import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { getEvidenceUrl } from "@/app/projects/[id]/runs/actions";

/**
 * Evidence viewer for a result. Screenshots and videos render inline
 * (video via a real <video controls> element — far more reliable than
 * opening a short .webm in a new tab); traces open in a new tab for download.
 */
export function EvidenceLinks({
  screenshot,
  video,
  trace,
}: {
  screenshot: string | null;
  video: string | null;
  trace: string | null;
}) {
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [screenshotUrl, setScreenshotUrl] = useState<string | null>(null);
  const [videoUrl, setVideoUrl] = useState<string | null>(null);

  function resolve(path: string, onUrl: (url: string) => void) {
    startTransition(async () => {
      const { url, error } = await getEvidenceUrl(path);
      if (url) onUrl(url);
      else setError(error ?? "Could not load evidence");
    });
  }

  function openInTab(path: string) {
    startTransition(async () => {
      const { url, error } = await getEvidenceUrl(path);
      if (url) window.open(url, "_blank", "noopener");
      else setError(error ?? "Could not open evidence");
    });
  }

  if (!screenshot && !video && !trace) return null;

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-2">
        {screenshot && (
          <Button size="sm" variant="outline" disabled={pending} onClick={() => resolve(screenshot, setScreenshotUrl)}>
            {screenshotUrl ? "Reload screenshot" : "Screenshot"}
          </Button>
        )}
        {video && (
          <Button size="sm" variant="outline" disabled={pending} onClick={() => resolve(video, setVideoUrl)}>
            {videoUrl ? "Reload video" : "Video"}
          </Button>
        )}
        {trace && (
          <Button size="sm" variant="outline" disabled={pending} onClick={() => openInTab(trace)}>
            Trace (download)
          </Button>
        )}
      </div>

      {error && <p className="text-xs text-destructive">{error}</p>}

      {screenshotUrl && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={screenshotUrl} alt="Final screenshot" className="max-h-96 rounded-md border" />
      )}

      {videoUrl && (
        <div className="space-y-1">
          <video
            key={videoUrl}
            src={videoUrl}
            controls
            playsInline
            preload="metadata"
            className="max-h-96 w-full rounded-md border bg-black"
            onLoadedMetadata={(e) => {
              // Playwright WebM lacks a duration header (Infinity/NaN) → force the
              // browser to compute it by seeking to the end, then back to start.
              const v = e.currentTarget;
              if (!isFinite(v.duration) || v.duration === 0) {
                const onSeeked = () => {
                  v.currentTime = 0;
                  v.removeEventListener("seeked", onSeeked);
                };
                v.addEventListener("seeked", onSeeked);
                v.currentTime = 1e9;
              }
            }}
          />
          <p className="text-xs text-muted-foreground">
            If the timeline shows 0:00, press play — the duration resolves once playback starts.{" "}
            <a href={videoUrl} target="_blank" rel="noopener" className="underline">
              Open in new tab
            </a>
            .
          </p>
        </div>
      )}
    </div>
  );
}
