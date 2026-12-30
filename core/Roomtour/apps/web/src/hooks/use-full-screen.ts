"use client";

import { useEffect, useState } from "react";

/**
 * Full screen for one part of a page. The part must fill the page itself while `full` is true
 * (`fixed inset-0`), because an iPhone has no full screen for a part of a page. We ask the browser
 * for the whole page and not for the part: a dropdown, a dialog and a toast open outside the part,
 * so nobody would see them.
 */
export function useFullScreen() {
  const [full, setFull] = useState(false);

  useEffect(() => {
    // Also when the person leaves with Escape or with a control of the browser.
    const changed = () => setFull(document.fullscreenElement !== null);
    const escape = (event: KeyboardEvent) => { if (event.key === "Escape") setFull(false); };
    document.addEventListener("fullscreenchange", changed);
    window.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("fullscreenchange", changed);
      window.removeEventListener("keydown", escape);
    };
  }, []);

  const toggle = () => {
    setFull(!full);
    if (document.fullscreenElement) void document.exitFullscreen();
    else if (!full) document.documentElement.requestFullscreen?.().catch(() => {});
  };

  return { full, toggle };
}
