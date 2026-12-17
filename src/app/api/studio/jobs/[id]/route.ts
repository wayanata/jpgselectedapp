import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { prisma } from "@/lib/prisma";

/**
 * Delete one of the signed-in photographer's jobs. The database cascades to the
 * job's saved selections and folders. Files in Google Drive are never touched:
 * the app only has read access to Drive.
 */
export async function DELETE(
  _req: Request,
  ctx: { params: Promise<{ id: string }> }
) {
  const session = await auth();
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { id } = await ctx.params;

  // The owner is part of the filter, so nobody can delete another photographer's
  // job. One plain DELETE, no transaction (the Neon HTTP adapter has none).
  const { count } = await prisma.job.deleteMany({
    where: { id, photographerId: session.user.id },
  });
  if (count === 0) {
    return NextResponse.json({ error: "Job not found" }, { status: 404 });
  }

  return NextResponse.json({ ok: true });
}
