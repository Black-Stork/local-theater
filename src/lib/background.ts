import "server-only";
import { listTorrents } from "@/lib/db";
import { ensureReadyShareFolders } from "@/lib/download-root";
import { startScanCron } from "@/lib/scan-cron";
import { getTorrentManager } from "@/lib/torrent-manager";

type BootGlobal = {
  __localTorrentBootstrapped?: boolean;
  __localTorrentShareTimer?: NodeJS.Timeout;
};

/** Idempotent boot for Node-only background jobs. */
export function ensureBackgroundJobs() {
  startScanCron();
  startShareKeepAlive();

  const boot = globalThis as BootGlobal;
  if (boot.__localTorrentBootstrapped) return;
  boot.__localTorrentBootstrapped = true;
  void bootstrapTorrentRuntime();
}

/** Remount ReadySHARE periodically so sleep/idle drops heal without Finder. */
function startShareKeepAlive() {
  const g = globalThis as BootGlobal;
  if (g.__localTorrentShareTimer) return;
  const tick = () => {
    void ensureReadyShareFolders().then((status) => {
      if (status.remounted) {
        console.log("[smb] keep-alive remounted ReadySHARE");
      } else if (!status.ok) {
        console.warn("[smb] keep-alive:", status.message);
      }
    });
  };
  tick();
  g.__localTorrentShareTimer = setInterval(tick, 60_000);
  g.__localTorrentShareTimer.unref?.();
}

async function bootstrapTorrentRuntime() {
  const manager = getTorrentManager();
  try {
    await manager.applySpeedLimits();
  } catch (error) {
    console.warn(
      "[local-torrent] speed limits:",
      error instanceof Error ? error.message : error,
    );
  }

  for (const row of listTorrents()) {
    if (row.status === "promoting") {
      try {
        await manager.resumePromote(row.id);
      } catch {
        // staging already gone or save path unreachable — leave the row
      }
      continue;
    }
    if (row.status !== "downloading" && row.status !== "queued") continue;
    try {
      await manager.start(row.id);
    } catch {
      // stale queue rows or missing sidecars are skipped quietly
    }
  }
}
