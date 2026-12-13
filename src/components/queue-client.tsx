"use client";

import { Plus, RefreshCw, X } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { AddTorrentForm } from "@/components/add-torrent-form";
import { TorrentCard } from "@/components/torrent-card";
import { Button } from "@/components/ui/button";
import type { Category } from "@/lib/db/schema";
import type { TorrentView } from "@/lib/types";

type ScanResult = {
  imported: unknown[];
  refreshed: unknown[];
  missing: unknown[];
  error?: string;
};

export function QueueClient({
  initial,
  categories,
  initialAddOpen = false,
}: {
  initial: TorrentView[];
  categories: Category[];
  initialAddOpen?: boolean;
}) {
  const [items, setItems] = useState(initial);
  const [scanning, setScanning] = useState(false);
  const [scanNote, setScanNote] = useState<string | null>(null);
  const [addOpen, setAddOpen] = useState(initialAddOpen);
  const [busyId, setBusyId] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      const res = await fetch("/api/torrents", { cache: "no-store" });
      if (!res.ok) return;
      setItems((await res.json()) as TorrentView[]);
    } catch {
      // Dev server restarts / brief network blips — poll again next tick.
    }
  }, []);

  const runScan = useCallback(async () => {
    setScanning(true);
    try {
      const res = await fetch("/api/scan", { method: "POST" });
      const data = (await res.json()) as ScanResult;
      if (!res.ok) throw new Error(data.error || "Scan failed");
      await refresh();
      setScanNote(
        `Scan: +${data.imported?.length ?? 0} imported · ${data.refreshed?.length ?? 0} updated · ${data.missing?.length ?? 0} missing`,
      );
    } catch (error) {
      setScanNote(error instanceof Error ? error.message : "Scan failed");
    } finally {
      setScanning(false);
    }
  }, [refresh]);

  const hasRunning = items.some(
    (item) =>
      item.status === "downloading" ||
      item.status === "queued" ||
      item.status === "promoting",
  );

  useEffect(() => {
    // Live numbers only move while something is in the swarm; otherwise poll
    // just often enough to notice a new item from a scan or another device.
    const poll = setInterval(
      () => {
        void refresh();
      },
      hasRunning ? 1000 : 15_000,
    );
    return () => clearInterval(poll);
  }, [hasRunning, refresh]);

  useEffect(() => {
    if (!addOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setAddOpen(false);
    };
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = prev;
      window.removeEventListener("keydown", onKey);
    };
  }, [addOpen]);

  async function onRemove(id: string) {
    const confirmed = window.confirm(
      "Delete this torrent and its downloaded files from disk?",
    );
    if (!confirmed) return;
    setBusyId(id);
    try {
      await fetch(`/api/torrents/${id}?deleteFiles=1`, { method: "DELETE" });
      await refresh();
    } finally {
      setBusyId(null);
    }
  }

  async function onStop(id: string) {
    setBusyId(id);
    try {
      await fetch(`/api/torrents/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "stop" }),
      });
      await refresh();
    } finally {
      setBusyId(null);
    }
  }

  async function onStart(id: string) {
    setBusyId(id);
    try {
      await fetch(`/api/torrents/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "start" }),
      });
      await refresh();
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="space-y-4">
      <div className="relative z-10 flex items-center gap-2">
        <button
          type="button"
          className="inline-flex h-11 min-w-20 touch-manipulation items-center justify-center gap-1.5 rounded-lg bg-accent px-4 text-sm font-medium text-accent-foreground"
          onClick={() => setAddOpen(true)}
        >
          <Plus className="size-4" />
          Add
        </button>
        <button
          type="button"
          className="inline-flex h-11 touch-manipulation items-center justify-center gap-1.5 rounded-lg border border-accent/40 bg-background px-4 text-sm font-medium disabled:opacity-50"
          disabled={scanning}
          onClick={() => void runScan()}
        >
          <RefreshCw className={`size-3.5 ${scanning ? "animate-spin" : ""}`} />
          {scanning ? "Scanning…" : "Scan"}
        </button>
      </div>

      <p className="text-xs text-muted-foreground">
        {scanNote ?? "Server cron scans folders every minute"}
      </p>

      {items.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-accent/35 bg-card/40 px-4 py-12 text-center">
          <p className="text-base font-medium">Queue is empty</p>
          <p className="mt-1 text-sm text-muted-foreground">
            Tap Add to start a download, or drop files into a category folder.
          </p>
          <button
            type="button"
            className="mt-4 inline-flex h-11 touch-manipulation items-center justify-center gap-1.5 rounded-lg bg-accent px-4 text-sm font-medium text-accent-foreground"
            onClick={() => setAddOpen(true)}
          >
            <Plus className="size-4" />
            Add torrent
          </button>
        </div>
      ) : (
        <div className="space-y-3">
          {items.map((torrent) => (
            <TorrentCard
              key={torrent.id}
              torrent={torrent}
              onRemove={onRemove}
              onStart={onStart}
              onStop={onStop}
              busy={busyId === torrent.id}
            />
          ))}
        </div>
      )}

      {addOpen ? (
        <div className="fixed inset-0 z-[60] flex flex-col justify-end">
          <button
            type="button"
            aria-label="Dismiss"
            className="absolute inset-0 bg-black/60"
            onClick={() => setAddOpen(false)}
          />
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="add-torrent-title"
            className="relative z-10 flex max-h-[min(90dvh,calc(100dvh-4.5rem))] flex-col rounded-t-2xl border border-accent/40 bg-popover pb-[env(safe-area-inset-bottom)] shadow-2xl"
          >
            <div className="flex items-start justify-between gap-3 border-b border-border px-4 py-3">
              <div className="min-w-0 text-left">
                <h2
                  id="add-torrent-title"
                  className="font-heading text-base font-medium text-foreground"
                >
                  Add torrent
                </h2>
                <p className="text-sm text-muted-foreground">
                  Upload a .torrent or paste a magnet link
                </p>
              </div>
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                className="shrink-0"
                onClick={() => setAddOpen(false)}
              >
                <X className="size-4" />
                <span className="sr-only">Close</span>
              </Button>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-4">
              <AddTorrentForm
                categories={categories}
                onSuccess={() => {
                  setAddOpen(false);
                  void refresh();
                }}
              />
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
