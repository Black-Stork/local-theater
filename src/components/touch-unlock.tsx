"use client";

import { useEffect } from "react";

/**
 * iOS Safari / standalone PWA: dialog libraries (Base UI, Radix) set
 * `pointer-events: none` / `inert` / overflow locks on <body> while open.
 * If cleanup is skipped (backgrounding, failed close, navigation), the page
 * looks fine but nothing under the bottom nav receives taps.
 */
function unlockDocument() {
  const body = document.body;
  const html = document.documentElement;

  if (body.style.pointerEvents === "none") {
    body.style.pointerEvents = "";
  }
  if (html.style.pointerEvents === "none") {
    html.style.pointerEvents = "";
  }
  if (body.hasAttribute("inert")) {
    body.removeAttribute("inert");
  }
  if (html.hasAttribute("inert")) {
    html.removeAttribute("inert");
  }
  // Only clear overflow we (or a dialog) forced — leave author CSS alone.
  if (body.style.overflow === "hidden") {
    body.style.overflow = "";
  }

  // Drop orphaned Base UI internal backdrops left after a stuck modal.
  document.querySelectorAll("[data-base-ui-inert]").forEach((el) => {
    const parent = el.parentElement;
    el.remove();
    if (
      parent &&
      parent.childElementCount === 0 &&
      parent.hasAttribute("data-base-ui-portal")
    ) {
      parent.remove();
    }
  });
}

export function TouchUnlock() {
  useEffect(() => {
    unlockDocument();

    const onShow = () => unlockDocument();
    const onTouch = () => {
      // If a modal is actually open, leave locks alone.
      const modalOpen = Boolean(
        document.querySelector(
          '[role="dialog"][aria-modal="true"], [data-slot="sheet-content"], [data-slot="dialog-content"]',
        ),
      );
      if (modalOpen) return;
      if (
        document.body.style.pointerEvents === "none" ||
        document.body.hasAttribute("inert") ||
        document.querySelector("[data-base-ui-inert]")
      ) {
        unlockDocument();
      }
    };

    window.addEventListener("pageshow", onShow);
    window.addEventListener("focus", onShow);
    document.addEventListener("visibilitychange", onShow);
    document.addEventListener("touchstart", onTouch, { passive: true });
    document.addEventListener("pointerdown", onTouch, { passive: true });

    const id = window.setInterval(() => {
      if (document.visibilityState !== "visible") return;
      const modalOpen = Boolean(
        document.querySelector(
          '[role="dialog"][aria-modal="true"], [data-slot="sheet-content"], [data-slot="dialog-content"]',
        ),
      );
      if (modalOpen) return;
      if (
        document.body.style.pointerEvents === "none" ||
        document.body.hasAttribute("inert") ||
        document.querySelector("[data-base-ui-inert]")
      ) {
        unlockDocument();
      }
    }, 1000);

    return () => {
      window.removeEventListener("pageshow", onShow);
      window.removeEventListener("focus", onShow);
      document.removeEventListener("visibilitychange", onShow);
      document.removeEventListener("touchstart", onTouch);
      document.removeEventListener("pointerdown", onTouch);
      window.clearInterval(id);
    };
  }, []);

  return null;
}
