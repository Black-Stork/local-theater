import "server-only";
import { execFile } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { promisify } from "node:util";
import { getSettingsMap } from "@/lib/db";

const execFileAsync = promisify(execFile);

export type SmbMountConfig = {
  host: string;
  share: string;
  user: string;
  /** Absolute mount point, e.g. /Volumes/9D41DB26 */
  mountPoint: string;
  autoRemount: boolean;
};

function volumeFromDownloadRoot(downloadRoot: string) {
  const parts = path.resolve(downloadRoot).split(path.sep);
  if (parts[1] === "Volumes" && parts[2]) {
    return path.join("/", "Volumes", parts[2]);
  }
  return null;
}

export function getSmbMountConfig(
  settings = getSettingsMap(),
): SmbMountConfig | null {
  const mountPoint =
    settings.smbMountPoint?.trim() ||
    volumeFromDownloadRoot(settings.downloadRoot);
  if (!mountPoint) return null;

  const shareFromMount = path.basename(mountPoint);
  return {
    host: (settings.smbHost || "readyshare").trim() || "readyshare",
    share: (settings.smbShare || shareFromMount).trim() || shareFromMount,
    user: (settings.smbUser || "GUEST").trim() || "GUEST",
    mountPoint,
    autoRemount: settings.smbAutoRemount !== "0",
  };
}

function smbUrl(cfg: SmbMountConfig) {
  // Guest SMB — same style Finder uses for ReadySHARE.
  const user = encodeURIComponent(cfg.user);
  const host = cfg.host.replace(/^\/\//, "");
  const share = cfg.share.replace(/^\//, "");
  return `//${user}:@${host}/${share}`;
}

async function run(cmd: string, args: string[]) {
  try {
    const { stdout, stderr } = await execFileAsync(cmd, args, {
      timeout: 20_000,
    });
    return { ok: true as const, stdout, stderr };
  } catch (error) {
    const err = error as {
      message?: string;
      stdout?: string;
      stderr?: string;
      code?: number | string;
    };
    return {
      ok: false as const,
      stdout: err.stdout || "",
      stderr: err.stderr || err.message || String(error),
      code: err.code,
    };
  }
}

export function isMountPointLive(mountPoint: string) {
  if (!fs.existsSync(mountPoint)) return false;
  try {
    fs.readdirSync(mountPoint);
    return true;
  } catch {
    return false;
  }
}

async function unmountIfNeeded(mountPoint: string) {
  if (!fs.existsSync(mountPoint)) return;
  // Prefer diskutil on macOS; fall back to umount.
  const diskutil = await run("diskutil", ["unmount", "force", mountPoint]);
  if (diskutil.ok) return;
  await run("umount", ["-f", mountPoint]);
}

/**
 * Ensure ReadySHARE (or configured SMB) is mounted.
 * Safe to call often — no-ops when already healthy.
 */
export async function ensureSmbMounted(force = false): Promise<{
  ok: boolean;
  remounted: boolean;
  message: string;
}> {
  const cfg = getSmbMountConfig();
  if (!cfg) {
    return {
      ok: true,
      remounted: false,
      message: "Download root is not under /Volumes — nothing to remount",
    };
  }
  if (!cfg.autoRemount && !force) {
    return {
      ok: isMountPointLive(cfg.mountPoint),
      remounted: false,
      message: "Auto-remount is disabled in settings",
    };
  }

  if (!force && isMountPointLive(cfg.mountPoint)) {
    return {
      ok: true,
      remounted: false,
      message: `Already mounted at ${cfg.mountPoint}`,
    };
  }

  console.log(
    `[smb] remounting ${smbUrl(cfg)} → ${cfg.mountPoint}${force ? " (force)" : ""}`,
  );

  // Stale /Volumes entries that exist but aren't usable.
  if (fs.existsSync(cfg.mountPoint) && !isMountPointLive(cfg.mountPoint)) {
    await unmountIfNeeded(cfg.mountPoint);
  } else if (force && fs.existsSync(cfg.mountPoint)) {
    await unmountIfNeeded(cfg.mountPoint);
  }

  try {
    fs.mkdirSync(cfg.mountPoint, { recursive: true });
  } catch (error) {
    // Finder may own the mount point; mount_smbfs can still attach.
    console.warn(
      "[smb] mkdir mount point:",
      error instanceof Error ? error.message : error,
    );
  }

  const mount = await run("mount_smbfs", [
    "-o",
    "automounted",
    smbUrl(cfg),
    cfg.mountPoint,
  ]);

  if (!mount.ok) {
    // Fallback: ask Finder/GUI session to connect (works when logged in).
    const open = await run("open", [
      `smb://${encodeURIComponent(cfg.user)}:@${cfg.host}/${cfg.share}`,
    ]);
    // Give Finder a moment to attach.
    await new Promise((r) => setTimeout(r, 2500));
    if (isMountPointLive(cfg.mountPoint)) {
      return {
        ok: true,
        remounted: true,
        message: `Remounted via Finder open (${cfg.host}/${cfg.share})`,
      };
    }
    return {
      ok: false,
      remounted: false,
      message:
        mount.stderr ||
        open.stderr ||
        `Failed to mount smb://${cfg.host}/${cfg.share}. Is the router/ReadySHARE online?`,
    };
  }

  if (!isMountPointLive(cfg.mountPoint)) {
    return {
      ok: false,
      remounted: false,
      message: `mount_smbfs returned ok but ${cfg.mountPoint} is still unavailable`,
    };
  }

  return {
    ok: true,
    remounted: true,
    message: `Mounted ${cfg.host}/${cfg.share} at ${cfg.mountPoint}`,
  };
}
