import { prisma } from "@/lib/prisma";
import { openJobFiles } from "@/lib/drive";
import {
  attachmentHeader,
  safeEntryNames,
  zipStream,
  type ZipEntry,
} from "@/lib/zip-stream";

/** Every selected file of a job, original quality from Drive, as one ZIP. */
export async function GET(
  _req: Request,
  ctx: { params: Promise<{ slug: string }> }
) {
  const { slug } = await ctx.params;

  const job = await prisma.job.findUnique({
    where: { slug },
    select: {
      title: true,
      driveFolderId: true,
      photographerId: true,
      selections: {
        orderBy: { createdAt: "asc" },
        select: { driveFileId: true, name: true },
      },
    },
  });
  if (!job) return plain("Job not found.", 404);
  if (job.selections.length === 0) {
    return plain("No files have been selected yet.", 404);
  }

  let open: Awaited<ReturnType<typeof openJobFiles>>;
  try {
    open = await openJobFiles(job.photographerId, job.driveFolderId);
  } catch (e) {
    console.error("ZIP download: Google Drive access failed", e);
    return plain(
      "Could not reach the studio's Google Drive. Please try again later.",
      502
    );
  }

  // Files that are gone, moved out of the job folder or not downloadable (a
  // Google Doc, say) are left out of the ZIP and listed in a note inside it.
  const missing: string[] = [];
  const names = safeEntryNames(job.selections.map((s) => s.name));
  const entries: ZipEntry[] = job.selections.map((s, i) => ({
    name: names[i],
    open: async () => {
      const file = await open(s.driveFileId).catch(() => null);
      if (!file) missing.push(s.name);
      return file;
    },
  }));
  entries.push({
    name: "_not included.txt",
    open: async () => {
      if (missing.length === 0) return null;
      const note = new Blob([
        "These selected files could not be downloaded from Google Drive " +
          "(deleted, moved out of the job folder, or not a downloadable file):\r\n\r\n" +
          missing.join("\r\n") +
          "\r\n",
      ]);
      return { stream: note.stream(), size: note.size };
    },
  });

  return new Response(zipStream(entries), {
    headers: {
      "Content-Type": "application/zip",
      "Content-Disposition": attachmentHeader(
        `${job.title.trim() || "Selections"} - selected.zip`
      ),
      "Cache-Control": "no-store",
    },
  });
}

function plain(message: string, status: number) {
  return new Response(message, {
    status,
    headers: { "Content-Type": "text/plain; charset=utf-8" },
  });
}
