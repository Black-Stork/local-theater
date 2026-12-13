import { NextResponse } from "next/server";
import {
  ensureReadyShareFolders,
  getDownloadRootStatus,
} from "@/lib/download-root";
import { ensureSmbMounted } from "@/lib/smb-mount";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  return NextResponse.json(getDownloadRootStatus());
}

/** Remount check + recreate Movies/Shows folders if the share is back. */
export async function POST() {
  await ensureSmbMounted(true);
  const status = await ensureReadyShareFolders();
  return NextResponse.json(status, { status: status.ok ? 200 : 503 });
}
