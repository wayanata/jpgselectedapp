"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  GRID_THUMB_SIZE,
  PhotoViewer,
  driveImageAtSize,
} from "@/components/PhotoViewer";

type DriveEntry = {
  id: string;
  name: string;
  mimeType?: string | null;
  thumbnailLink?: string | null;
  webViewLink?: string | null;
  iconLink?: string | null;
};

type Crumb = { id: string; name: string };

type SelectedMap = Record<
  string,
  {
    driveFileId: string;
    name: string;
    mimeType?: string | null;
    thumbnailLink?: string | null;
    webViewLink?: string | null;
    iconLink?: string | null;
  }
>;

function isFolder(mime?: string | null) {
  return mime === "application/vnd.google-apps.folder";
}

function isImage(mime?: string | null) {
  return !!mime?.startsWith("image/");
}

export function JobWorkspace({ customerToken }: { customerToken: string }) {
  const [rootFolderId, setRootFolderId] = useState<string | null>(null);
  const [crumbs, setCrumbs] = useState<Crumb[]>([]);
  const folderId =
    crumbs.length && rootFolderId
      ? crumbs[crumbs.length - 1].id
      : rootFolderId ?? "";

  const [listToken, setListToken] = useState<string | undefined>();
  const [entries, setEntries] = useState<DriveEntry[]>([]);
  const [loadingDrive, setLoadingDrive] = useState(false);
  const [driveError, setDriveError] = useState<string | null>(null);

  const [selected, setSelected] = useState<SelectedMap>({});
  const [imagesOnly, setImagesOnly] = useState(true);
  const [viewerIndex, setViewerIndex] = useState<number | null>(null);

  const [jobTitle, setJobTitle] = useState("");
  const [photographerUrl, setPhotographerUrl] = useState<string | null>(null);
  const [loadingJob, setLoadingJob] = useState(true);
  // Why the job could not be opened: "gone" when the link matches no job (the
  // photographer deleted it, or the link is incomplete), "failed" otherwise.
  const [jobProblem, setJobProblem] = useState<"gone" | "failed" | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveMsg, setSaveMsg] = useState<string | null>(null);

  const loadJob = useCallback(async () => {
    setLoadingJob(true);
    setJobProblem(null);
    try {
      const res = await fetch(`/api/pick/${customerToken}/job`);
      if (res.status === 404) {
        setJobProblem("gone");
        return;
      }
      if (!res.ok) throw new Error("Could not load job");
      const data = await res.json();
      setJobTitle(data.job.title);
      setPhotographerUrl(data.photographerUrl);
      setRootFolderId(data.driveFolderId);
      const next: SelectedMap = {};
      for (const s of data.job.selections ?? []) {
        next[s.driveFileId] = {
          driveFileId: s.driveFileId,
          name: s.name,
          mimeType: s.mimeType,
          thumbnailLink: s.thumbnailLink,
          webViewLink: s.webViewLink,
          iconLink: s.iconLink,
        };
      }
      setSelected(next);
    } catch {
      setJobProblem("failed");
    } finally {
      setLoadingJob(false);
    }
  }, [customerToken]);

  useEffect(() => {
    void loadJob();
  }, [loadJob]);

  const fetchPage = useCallback(
    async (token?: string) => {
      if (!rootFolderId || !folderId) return;
      setLoadingDrive(true);
      setDriveError(null);
      try {
        const params = new URLSearchParams({
          jobToken: customerToken,
          folderId,
        });
        if (token) params.set("pageToken", token);
        const res = await fetch(`/api/drive/browse?${params}`);
        const data = await res.json();
        if (!res.ok) throw new Error(data.error ?? "Drive request failed");
        const files = (data.files ?? []) as DriveEntry[];
        setEntries((prev) => (token ? [...prev, ...files] : files));
        setListToken(data.nextPageToken ?? undefined);
      } catch (e) {
        setDriveError(e instanceof Error ? e.message : "Drive error");
      } finally {
        setLoadingDrive(false);
      }
    },
    [customerToken, folderId, rootFolderId]
  );

  useEffect(() => {
    if (!rootFolderId) return;
    setEntries([]);
    setListToken(undefined);
    void fetchPage();
  }, [folderId, rootFolderId, fetchPage]);

  const visibleEntries = useMemo(() => {
    return entries.filter((e) => {
      if (isFolder(e.mimeType)) return true;
      if (!imagesOnly) return true;
      return isImage(e.mimeType);
    });
  }, [entries, imagesOnly]);

  // Files with a preview open in the full-screen viewer (zoom + swipe).
  const viewable = useMemo(
    () =>
      visibleEntries.filter((e) => !isFolder(e.mimeType) && !!e.thumbnailLink),
    [visibleEntries]
  );

  // Near the end of what is loaded: fetch the next page so swiping continues.
  function showInViewer(i: number) {
    setViewerIndex(i);
    if (listToken && !loadingDrive && i >= viewable.length - 3) {
      void fetchPage(listToken);
    }
  }

  function enterFolder(c: Crumb) {
    setCrumbs((prev) => [...prev, c]);
  }

  async function saveSelections() {
    setSaving(true);
    setSaveMsg(null);
    try {
      const files = Object.values(selected);
      const res = await fetch(`/api/pick/${customerToken}/selections`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ files }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Save failed");
      setSaveMsg(`Saved ${data.selections?.length ?? files.length} images.`);
    } catch (e) {
      setSaveMsg(e instanceof Error ? e.message : "Save failed");
    } finally {
      setSaving(false);
    }
  }

  function openEntry(entry: DriveEntry) {
    if (isFolder(entry.mimeType)) {
      enterFolder({ id: entry.id, name: entry.name });
      return;
    }
    const i = viewable.findIndex((e) => e.id === entry.id);
    if (i >= 0) showInViewer(i);
    else toggleFile(entry);
  }

  function toggleFile(entry: DriveEntry) {
    if (isFolder(entry.mimeType)) return;
    setSelected((prev) => {
      const next = { ...prev };
      if (next[entry.id]) delete next[entry.id];
      else {
        next[entry.id] = {
          driveFileId: entry.id,
          name: entry.name,
          mimeType: entry.mimeType,
          thumbnailLink: entry.thumbnailLink,
          webViewLink: entry.webViewLink,
          iconLink: entry.iconLink,
        };
      }
      return next;
    });
  }

  const selectedCount = Object.keys(selected).length;

  if (loadingJob) {
    return (
      <div className="flex min-h-[40vh] items-center justify-center text-zinc-500">
        Loading job…
      </div>
    );
  }

  // No workspace (instructions, Save button, folder) when there is no job to
  // pick from: just say what happened and what to do.
  if (jobProblem) {
    const gone = jobProblem === "gone";
    return (
      <div className="mx-auto flex min-h-[40vh] w-full max-w-md flex-col items-center justify-center px-6 py-12 text-center">
        <h1 className="text-xl font-semibold text-white">
          {gone ? "This link is no longer active" : "Could not load this page"}
        </h1>
        <p className="mt-3 text-sm leading-relaxed text-zinc-400">
          {gone
            ? "Your photographer may have closed this selection, or the link is incomplete. Please ask them for a new link."
            : "Check your connection and try again."}
        </p>
        {!gone && (
          <button
            type="button"
            onClick={() => void loadJob()}
            className="mt-6 rounded-xl bg-amber-500 px-5 py-3 text-sm font-medium text-zinc-950 hover:bg-amber-400"
          >
            Try again
          </button>
        )}
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-6xl px-4 py-8">
      <div className="flex flex-wrap items-start justify-between gap-6">
        <div>
          <Link
            href="/"
            className="text-sm text-zinc-500 hover:text-zinc-300"
          >
            ← Home
          </Link>
          <h1 className="mt-3 text-2xl font-semibold text-white">{jobTitle}</h1>
          <p className="mt-2 max-w-xl text-sm text-zinc-400">
            Browse the gallery folder your photographer set up. Tap a photo to
            see it large and zoom in. Tap + (or Select in the large view) to
            pick it, then save. No Google sign-in required on your side.
          </p>
        </div>
        <div className="flex flex-col items-end gap-2">
          <button
            type="button"
            disabled={saving}
            onClick={saveSelections}
            className="rounded-xl bg-amber-500 px-4 py-2.5 text-sm font-medium text-zinc-950 hover:bg-amber-400 disabled:opacity-50"
          >
            {saving ? "Saving…" : `Save selection (${selectedCount})`}
          </button>
          {saveMsg && (
            <p className="max-w-xs text-right text-xs text-zinc-400">{saveMsg}</p>
          )}
        </div>
      </div>

      {photographerUrl && (
        <div className="mt-8 rounded-xl border border-zinc-800 bg-zinc-900/50 p-4">
          <p className="text-xs font-medium uppercase tracking-wide text-zinc-500">
            Photographer review link
          </p>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <code className="break-all rounded-lg bg-zinc-950 px-3 py-2 text-sm text-amber-200/90">
              {photographerUrl}
            </code>
            <button
              type="button"
              className="rounded-lg border border-zinc-700 px-3 py-2 text-xs text-zinc-300 hover:bg-zinc-800"
              onClick={() =>
                navigator.clipboard.writeText(photographerUrl).catch(() => {})
              }
            >
              Copy
            </button>
          </div>
          <p className="mt-2 text-xs text-zinc-500">
            Send this to your photographer when you&apos;re ready — they can see and
            download your picks without needing your Google account.
          </p>
        </div>
      )}

      <div className="mt-10 flex flex-wrap items-center gap-3 border-b border-zinc-800 pb-4">
        <span className="text-sm text-zinc-500">Path:</span>
        <button
          type="button"
          className="text-sm text-amber-400/90 hover:underline"
          onClick={() => setCrumbs([])}
        >
          Gallery folder
        </button>
        {crumbs.map((c, i) => (
          <span key={c.id} className="flex items-center gap-2 text-sm">
            <span className="text-zinc-600">/</span>
            <button
              type="button"
              className={
                i === crumbs.length - 1
                  ? "text-white"
                  : "text-zinc-400 hover:text-white"
              }
              onClick={() => setCrumbs((prev) => prev.slice(0, i + 1))}
            >
              {c.name}
            </button>
          </span>
        ))}
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-4">
        <label className="flex cursor-pointer items-center gap-2 text-sm text-zinc-400">
          <input
            type="checkbox"
            checked={imagesOnly}
            onChange={(e) => setImagesOnly(e.target.checked)}
            className="rounded border-zinc-600 bg-zinc-900"
          />
          Hide non-images in this folder
        </label>
        {loadingDrive && (
          <span className="text-sm text-zinc-600">Loading…</span>
        )}
      </div>

      {driveError && (
        <p className="mt-4 rounded-lg border border-red-900/50 bg-red-950/30 px-4 py-3 text-sm text-red-200">
          {driveError}
        </p>
      )}

      <div className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5">
        {visibleEntries.map((entry) => {
          const folder = isFolder(entry.mimeType);
          const picked = !folder && !!selected[entry.id];
          return (
            <div
              key={entry.id}
              className={`group relative overflow-hidden rounded-xl border transition ${
                picked
                  ? "border-amber-500 ring-1 ring-amber-500/40"
                  : "border-zinc-800 hover:border-zinc-600"
              }`}
            >
              <button
                type="button"
                onClick={() => openEntry(entry)}
                aria-label={
                  folder ? `Open folder ${entry.name}` : `View ${entry.name}`
                }
                className="flex w-full flex-col text-left"
              >
                <div className="relative aspect-square w-full overflow-hidden bg-zinc-900">
                  {folder ? (
                    <div className="flex h-full items-center justify-center text-4xl">
                      📁
                    </div>
                  ) : entry.thumbnailLink ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={driveImageAtSize(entry.thumbnailLink, GRID_THUMB_SIZE)}
                      alt=""
                      loading="lazy"
                      draggable={false}
                      referrerPolicy="no-referrer"
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <div className="flex h-full items-center justify-center text-xs text-zinc-600">
                      No preview
                    </div>
                  )}
                </div>
                <div className="border-t border-zinc-800 p-2">
                  <p className="truncate text-xs font-medium text-zinc-200">
                    {entry.name}
                  </p>
                  {folder && (
                    <p className="text-[10px] text-zinc-500">Open folder</p>
                  )}
                </div>
              </button>
              {!folder && (
                <button
                  type="button"
                  onClick={() => toggleFile(entry)}
                  aria-pressed={picked}
                  aria-label={
                    picked ? `Unselect ${entry.name}` : `Select ${entry.name}`
                  }
                  className="absolute right-0 top-0 flex h-12 w-12 items-center justify-center"
                >
                  <span
                    className={`flex h-8 w-8 items-center justify-center rounded-full text-sm font-bold shadow ${
                      picked
                        ? "bg-amber-500 text-zinc-950"
                        : "border border-zinc-500 bg-zinc-950/80 text-zinc-200"
                    }`}
                  >
                    {picked ? "✓" : "+"}
                  </span>
                </button>
              )}
            </div>
          );
        })}
      </div>

      {listToken && (
        <div className="mt-8 flex justify-center">
          <button
            type="button"
            disabled={loadingDrive}
            onClick={() => fetchPage(listToken)}
            className="rounded-xl border border-zinc-700 px-6 py-2 text-sm text-zinc-300 hover:bg-zinc-800 disabled:opacity-50"
          >
            Load more in this folder
          </button>
        </div>
      )}

      {viewerIndex != null && viewable[viewerIndex] && (
        <PhotoViewer
          items={viewable}
          index={viewerIndex}
          onIndexChange={showInViewer}
          onClose={() => setViewerIndex(null)}
          isSelected={(id) => !!selected[id]}
          onToggleSelect={(item) => {
            const entry = viewable.find((e) => e.id === item.id);
            if (entry) toggleFile(entry);
          }}
          selectedCount={selectedCount}
        />
      )}
    </div>
  );
}
