import "server-only";
import fs from "node:fs";
import path from "node:path";
import { getSettingsMap, listCategories } from "@/lib/db";
import { ensureSmbMounted, isMountPointLive } from "@/lib/smb-mount";

export type DownloadRootStatus = {
  downloadRoot: string;
  ok: boolean;
  mounted: boolean;
  writable: boolean;
  remounted?: boolean;
  message: string | null;
};

function volumeRoot(downloadRoot: string) {
  const parts = path.resolve(downloadRoot).split(path.sep);
  if (parts[1] === "Volumes" && parts[2]) {
    return path.join("/", "Volumes", parts[2]);
  }
  return null;
}

export function getDownloadRootStatus(
  downloadRoot = getSettingsMap().downloadRoot,
): DownloadRootStatus {
  const vol = volumeRoot(downloadRoot);

  if (vol && !isMountPointLive(vol)) {
    return {
      downloadRoot,
      ok: false,
      mounted: false,
      writable: false,
      message:
        `ReadySHARE is not mounted at ${vol}. Local Bay will try to remount automatically.`,
    };
  }

  try {
    fs.mkdirSync(downloadRoot, { recursive: true });
  } catch (error) {
    const code =
      error && typeof error === "object" && "code" in error
        ? String(error.code)
        : "";
    return {
      downloadRoot,
      ok: false,
      mounted: Boolean(vol && isMountPointLive(vol)),
      writable: false,
      message:
        code === "EACCES" || code === "EPERM"
          ? `No write permission for ${downloadRoot}. Local Bay will try remounting ReadySHARE.`
          : `Cannot use download folder ${downloadRoot}: ${
              error instanceof Error ? error.message : String(error)
            }`,
    };
  }

  const probe = path.join(downloadRoot, `.local-bay-write-${process.pid}`);
  try {
    fs.writeFileSync(probe, "ok");
    fs.rmSync(probe, { force: true });
  } catch {
    return {
      downloadRoot,
      ok: false,
      mounted: true,
      writable: false,
      message: `Download folder is not writable: ${downloadRoot}. Will try remount.`,
    };
  }

  return {
    downloadRoot,
    ok: true,
    mounted: true,
    writable: true,
    message: null,
  };
}

/** Remount if needed, then ensure category folders. */
export async function ensureReadyShareFolders(downloadRoot?: string) {
  const root = downloadRoot ?? getSettingsMap().downloadRoot;
  let remounted = false;
  let status = getDownloadRootStatus(root);

  if (!status.ok) {
    const mount = await ensureSmbMounted(!status.writable && status.mounted);
    remounted = mount.remounted;
    status = getDownloadRootStatus(root);
    if (!status.ok) {
      return {
        ...status,
        remounted,
        message: mount.message || status.message,
      };
    }
  }

  for (const cat of listCategories()) {
    const dir = path.join(root, cat.name);
    try {
      fs.mkdirSync(dir, { recursive: true });
    } catch {
      const mount = await ensureSmbMounted(true);
      remounted = remounted || mount.remounted;
      try {
        fs.mkdirSync(dir, { recursive: true });
      } catch (retryError) {
        return {
          downloadRoot: root,
          ok: false,
          mounted: false,
          writable: false,
          remounted,
          message: `Cannot create ${cat.name} under ${root}: ${
            retryError instanceof Error ? retryError.message : String(retryError)
          }. ${mount.message}`,
        };
      }
    }
  }

  return { ...status, remounted, downloadRoot: root };
}
