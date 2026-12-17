"use client";

import { useEffect, useRef } from "react";

// A streamed dashboard section can arrive after Next has already tried to scroll to the hash.
export function useDashboardAnchor(id: string, ready = true) {
  const resolved = useRef(false);
  useEffect(() => {
    if (resolved.current) return;
    if (location.hash !== "#" + id) {
      resolved.current = true;
      return;
    }
    if (!ready) return;
    const frame = requestAnimationFrame(() => {
      resolved.current = true;
      if (location.hash !== "#" + id) return;
      document.getElementById(id)?.scrollIntoView({ block: "start", behavior: "instant" });
    });
    return () => cancelAnimationFrame(frame);
  }, [id, ready]);
}
