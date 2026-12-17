"use client";

import { useCallback, useEffect, useState } from "react";

type SelFile = {
  id: string;
  name: string;
  driveFileId: string;
  mimeType?: string | null;
  thumbnailLink?: string | null;
  webViewLink?: string | null;
};

type Job = {
  id: string;
  title: string;
  updatedAt: string;
  selections: SelFile[];
};

function Thumb({ link, className }: { link?: string | null; className: string }) {
  return (
    <div className={`overflow-hidden rounded-lg bg-zinc-900 ${className}`}>
      {link ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={link}
          alt=""
          loading="lazy"
          referrerPolicy="no-referrer"
          className="h-full w-full object-cover"
        />
      ) : (
        <div className="flex h-full items-center justify-center text-[10px] text-zinc-600">
          —
        </div>
      )}
    </div>
  );
}

export function PhotographerBoard({ slug }: { slug: string }) {
  const [job, setJob] = useState<Job | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/public/jobs/${slug}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Not found");
      setJob(data.job);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Error");
      setJob(null);
    } finally {
      setLoading(false);
    }
  }, [slug]);

  useEffect(() => {
    const t = setTimeout(() => {
      void load();
    }, 0);
    return () => clearTimeout(t);
  }, [load]);

  if (loading) {
    return (
      <div className="flex min-h-[40vh] items-center justify-center text-zinc-500">
        Loading…
      </div>
    );
  }

  if (error || !job) {
    return (
      <div className="mx-auto max-w-lg px-6 py-20 text-center">
        <p className="text-red-300">{error ?? "Job not found"}</p>
      </div>
    );
  }

  // w-full matters: <body> is a flex column, so without it this box shrink-wraps
  // its content, and the 640px-wide table made the whole page wider than a phone.
  return (
    <div className="mx-auto w-full max-w-6xl px-4 py-10">
      <header className="border-b border-zinc-800 pb-8">
        <p className="text-xs font-medium uppercase tracking-widest text-emerald-400/90">
          Photographer view
        </p>
        <h1 className="mt-2 text-3xl font-semibold text-white">{job.title}</h1>
        <p className="mt-2 text-sm text-zinc-500">
          Last updated {new Date(job.updatedAt).toLocaleString()} ·{" "}
          {job.selections.length} file
          {job.selections.length === 1 ? "" : "s"}
        </p>
        {job.selections.length > 0 && (
          <div className="mt-6">
            <a
              href={`/api/public/jobs/${encodeURIComponent(slug)}/download`}
              className="inline-flex w-full items-center justify-center rounded-xl bg-emerald-600 px-5 py-3 text-base font-medium text-white hover:bg-emerald-500 sm:w-auto"
            >
              Download all as ZIP
            </a>
            <p className="mt-2 text-xs text-zinc-500">
              Original files straight from Google Drive. A big selection can take
              a few minutes.
            </p>
          </div>
        )}
      </header>

      <section className="mt-10">
        <h2 className="text-lg font-medium text-white">Selected images</h2>

        {/* Phones: one card per photo instead of a table wider than the screen. */}
        {job.selections.length > 0 && (
          <ul className="mt-6 space-y-3 md:hidden">
            {job.selections.map((file) => (
              <li
                key={file.id}
                className="flex gap-3 rounded-xl border border-zinc-800 bg-zinc-950/40 p-3"
              >
                <Thumb link={file.thumbnailLink} className="h-20 w-20 shrink-0" />
                <div className="min-w-0 flex-1">
                  <p className="line-clamp-3 font-medium text-zinc-200 [overflow-wrap:anywhere]">
                    {file.name}
                  </p>
                  {file.webViewLink && (
                    <a
                      href={file.webViewLink}
                      target="_blank"
                      rel="noreferrer"
                      className="mt-1 inline-block py-1 text-sm text-emerald-400"
                    >
                      Open in Google Drive
                    </a>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}

        <div className="mt-6 hidden overflow-x-auto rounded-xl border border-zinc-800 md:block">
          <table className="w-full min-w-[640px] text-left text-sm">
            <thead className="border-b border-zinc-800 bg-zinc-900/80 text-xs uppercase text-zinc-500">
              <tr>
                <th className="px-4 py-3 font-medium">Preview</th>
                <th className="px-4 py-3 font-medium">Name</th>
                <th className="px-4 py-3 font-medium">Open</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-800">
              {job.selections.map((file) => (
                <tr key={file.id} className="bg-zinc-950/40">
                  <td className="px-4 py-3">
                    <Thumb link={file.thumbnailLink} className="h-14 w-14" />
                  </td>
                  <td className="max-w-xs px-4 py-3">
                    <p className="truncate font-medium text-zinc-200">
                      {file.name}
                    </p>
                    <p className="truncate text-xs text-zinc-600">
                      Drive ID: {file.driveFileId}
                    </p>
                  </td>
                  <td className="px-4 py-3">
                    {file.webViewLink ? (
                      <a
                        href={file.webViewLink}
                        target="_blank"
                        rel="noreferrer"
                        className="text-emerald-400 hover:underline"
                      >
                        Google Drive
                      </a>
                    ) : (
                      <span className="text-zinc-600">—</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {job.selections.length === 0 && (
          <p className="mt-8 text-center text-zinc-500">
            No images selected yet. Ask your client to save their selection from
            the customer dashboard.
          </p>
        )}
      </section>
    </div>
  );
}
