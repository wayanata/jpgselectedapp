"use client";

import { signIn, signOut, useSession } from "next-auth/react";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";

type JobRow = {
  id: string;
  title: string;
  slug: string;
  customerToken: string;
  driveFolderId: string;
  updatedAt: string;
  pickUrl: string;
  photographerUrl: string;
  _count: { selections: number };
};

export default function StudioPage() {
  const { data: session, status } = useSession();
  const [jobs, setJobs] = useState<JobRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [title, setTitle] = useState("Photo selections");
  const [driveFolderId, setDriveFolderId] = useState("");
  const [creating, setCreating] = useState(false);

  // Deleting: one job at a time shows its confirmation.
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const loadJobs = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/studio/jobs");
      if (!res.ok) throw new Error("Could not load jobs");
      const data = await res.json();
      setJobs(data.jobs ?? []);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Error");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!session?.user) return;
    void loadJobs();
  }, [session, loadJobs]);

  async function createJob(e: React.FormEvent) {
    e.preventDefault();
    setCreating(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch("/api/studio/jobs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title, driveFolderId }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Could not create job");
      setDriveFolderId("");
      await loadJobs();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Error");
    } finally {
      setCreating(false);
    }
  }

  function askDelete(jobId: string) {
    setConfirmDeleteId(jobId);
    setDeleteError(null);
    setNotice(null);
  }

  async function deleteJob(job: JobRow) {
    setDeletingId(job.id);
    setDeleteError(null);
    try {
      const res = await fetch(`/api/studio/jobs/${encodeURIComponent(job.id)}`, {
        method: "DELETE",
      });
      // 404 means it is already gone (say, deleted on another device): drop it here too.
      if (!res.ok && res.status !== 404) {
        throw new Error(
          res.status === 401
            ? "You were signed out. Sign in again, then delete the job."
            : "Could not delete the job. Please try again."
        );
      }
      setJobs((prev) => prev.filter((j) => j.id !== job.id));
      setConfirmDeleteId(null);
      setNotice(`Deleted “${job.title}”.`);
    } catch (e) {
      setDeleteError(
        // fetch itself throws a TypeError when the phone has no connection.
        e instanceof TypeError
          ? "Could not reach the server. Check your connection and try again."
          : e instanceof Error
            ? e.message
            : "Could not delete the job. Please try again."
      );
    } finally {
      setDeletingId(null);
    }
  }

  if (status === "loading") {
    return (
      <div className="flex min-h-[50vh] items-center justify-center text-zinc-500">
        Loading…
      </div>
    );
  }

  if (!session?.user) {
    return (
      <main className="mx-auto max-w-lg px-6 py-20">
        <h1 className="text-2xl font-semibold text-white">Photographer studio</h1>
        <p className="mt-3 text-zinc-400">
          Sign in with the Google account that owns your Drive galleries. You
          connect once here; clients only need the pick link you send them — no
          Google login on their side.
        </p>
        <button
          type="button"
          onClick={() => signIn("google")}
          className="mt-8 rounded-xl bg-white px-5 py-3 text-sm font-medium text-zinc-900 shadow hover:bg-zinc-100"
        >
          Continue with Google
        </button>
      </main>
    );
  }

  return (
    <main className="mx-auto max-w-3xl px-6 py-12">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <Link href="/" className="text-sm text-zinc-500 hover:text-zinc-300">
            ← Home
          </Link>
          <h1 className="mt-2 text-2xl font-semibold text-white">Studio</h1>
          <p className="mt-1 text-sm text-zinc-500">
            Signed in as {session.user.email}
          </p>
        </div>
        <button
          type="button"
          onClick={() => signOut({ callbackUrl: "/" })}
          className="text-sm text-zinc-500 hover:text-zinc-300"
        >
          Sign out
        </button>
      </div>

      <form
        onSubmit={createJob}
        className="mt-10 rounded-xl border border-zinc-800 bg-zinc-900/40 p-6"
      >
        <h2 className="text-lg font-medium text-white">New selection job</h2>
        <p className="mt-2 text-sm text-zinc-500">
          Paste your Google Drive folder link (or the folder ID). Clients will
          browse inside this folder only.
        </p>
        <label className="mt-4 block text-sm text-zinc-400">
          Title
          <input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            className="mt-1 w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-white"
          />
        </label>
        <label className="mt-4 block text-sm text-zinc-400">
          Drive folder URL or ID
          <input
            value={driveFolderId}
            onChange={(e) => setDriveFolderId(e.target.value)}
            placeholder="https://drive.google.com/drive/folders/…"
            className="mt-1 w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-white placeholder:text-zinc-600"
          />
        </label>
        <button
          type="submit"
          disabled={creating}
          className="mt-6 rounded-xl bg-amber-500 px-4 py-2.5 text-sm font-medium text-zinc-950 hover:bg-amber-400 disabled:opacity-50"
        >
          {creating ? "Creating…" : "Create job & links"}
        </button>
      </form>

      {error && (
        <p className="mt-6 rounded-lg border border-red-900/60 bg-red-950/40 px-4 py-3 text-sm text-red-200">
          {error}
        </p>
      )}

      <div className="mt-12">
        <h2 className="text-lg font-medium text-white">Your jobs</h2>
        {notice && (
          <p
            role="status"
            className="mt-4 rounded-lg border border-emerald-900/60 bg-emerald-950/30 px-4 py-3 text-sm text-emerald-200"
          >
            {notice}
          </p>
        )}
        {loading && (
          <p className="mt-4 text-sm text-zinc-500">Loading…</p>
        )}
        <ul className="mt-6 space-y-4">
          {jobs.map((job) => (
            <li
              key={job.id}
              className="rounded-xl border border-zinc-800 bg-zinc-900/40 p-4"
            >
              <p className="font-medium text-white">{job.title}</p>
              <p className="mt-1 text-xs text-zinc-500">
                {job._count.selections} selection(s) · Updated{" "}
                {new Date(job.updatedAt).toLocaleString()}
              </p>
              <div className="mt-3 space-y-2">
                <div>
                  <p className="text-[10px] uppercase tracking-wide text-zinc-500">
                    Client pick link (no Google login)
                  </p>
                  <div className="mt-1 flex flex-wrap items-center gap-2">
                    <code className="break-all text-xs text-amber-200/90">
                      {job.pickUrl}
                    </code>
                    <button
                      type="button"
                      className="rounded border border-zinc-700 px-2 py-1 text-[10px] text-zinc-400 hover:bg-zinc-800"
                      onClick={() =>
                        navigator.clipboard.writeText(job.pickUrl).catch(() => {})
                      }
                    >
                      Copy
                    </button>
                  </div>
                </div>
                <div>
                  <p className="text-[10px] uppercase tracking-wide text-zinc-500">
                    Your board (view and download picks)
                  </p>
                  <div className="mt-1 flex flex-wrap items-center gap-2">
                    <code className="break-all text-xs text-zinc-400">
                      {job.photographerUrl}
                    </code>
                    <button
                      type="button"
                      className="rounded border border-zinc-700 px-2 py-1 text-[10px] text-zinc-400 hover:bg-zinc-800"
                      onClick={() =>
                        navigator.clipboard
                          .writeText(job.photographerUrl)
                          .catch(() => {})
                      }
                    >
                      Copy
                    </button>
                  </div>
                </div>
              </div>
              <div className="mt-4 border-t border-zinc-800 pt-3">
                {confirmDeleteId === job.id ? (
                  <div>
                    <p className="text-sm font-medium text-white">
                      Delete “{job.title}”?
                    </p>
                    <p className="mt-1 text-sm text-zinc-400">
                      The client link and your board stop working.
                      {job._count.selections > 0 && (
                        <>
                          {" "}
                          Its {job._count.selections} saved selection(s) are
                          removed too, so download them from{" "}
                          <a
                            href={job.photographerUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="text-emerald-400 underline hover:text-emerald-300"
                          >
                            your board
                          </a>{" "}
                          first if you still need them.
                        </>
                      )}{" "}
                      Photos in Google Drive are not touched.
                    </p>
                    {deleteError && (
                      <p className="mt-2 text-sm text-red-300">{deleteError}</p>
                    )}
                    <div className="mt-3 flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => void deleteJob(job)}
                        disabled={deletingId === job.id}
                        className="rounded-xl bg-red-600 px-4 py-3 text-sm font-medium text-white hover:bg-red-500 disabled:opacity-50"
                      >
                        {deletingId === job.id ? "Deleting…" : "Yes, delete job"}
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(null)}
                        disabled={deletingId === job.id}
                        className="rounded-xl border border-zinc-700 px-4 py-3 text-sm text-zinc-300 hover:bg-zinc-800 disabled:opacity-50"
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => askDelete(job.id)}
                    disabled={deletingId !== null}
                    className="-ml-2 rounded-lg px-2 py-3 text-sm text-zinc-500 hover:bg-zinc-800 hover:text-red-300 disabled:opacity-50"
                  >
                    Delete job
                  </button>
                )}
              </div>
            </li>
          ))}
        </ul>
        {!loading && jobs.length === 0 && (
          <p className="mt-6 text-center text-sm text-zinc-500">
            No jobs yet. Create one above.
          </p>
        )}
      </div>
    </main>
  );
}
