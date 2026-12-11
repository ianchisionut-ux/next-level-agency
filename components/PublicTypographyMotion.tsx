"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";
import { publicMotionAllowed, usePublicMotion } from "@/lib/public-transitions";

const alreadyAnimated = "[data-reveal], .nl-hero, [hidden], [aria-hidden='true']";
const revealLead = 12;
const keyframes: Keyframe[] = [
  { opacity: 0.82, translate: "0 10px" },
  { opacity: 1, translate: "0 0" },
];

export default function PublicTypographyMotion() {
  const pathname = usePathname();
  const motion = usePublicMotion();

  useEffect(() => {
    if (!motion || typeof IntersectionObserver !== "function" || typeof HTMLElement.prototype.animate !== "function") return;
    const header = document.querySelector(".public-marketing-header");
    if (!header) return;
    const headings = [...document.querySelectorAll<HTMLElement>("main h1, main h2")].filter(heading => !heading.closest(alreadyAnimated));
    if (headings.length === 0) return;

    let active = true;
    const awaitingEntry = new Set<HTMLElement>();
    const running = new Map<HTMLElement, Animation>();
    const headerInset = Math.max(0, Math.min(Math.ceil(header.getBoundingClientRect().bottom), Math.floor(window.innerHeight / 3)));
    const observer = new IntersectionObserver(entries => {
      if (!active || !publicMotionAllowed()) return;
      for (const entry of entries) {
        const heading = entry.target as HTMLElement;
        if (!heading.isConnected) continue;
        if (!entry.isIntersecting) {
          // A heading that leaves below the viewport can animate on its next entry.
          if (entry.boundingClientRect.top >= (entry.rootBounds?.bottom ?? window.innerHeight + revealLead)) {
            awaitingEntry.add(heading);
            running.get(heading)?.cancel();
            running.delete(heading);
          }
          continue;
        }
        if (!awaitingEntry.delete(heading) || heading.matches(":focus-within")) continue;
        const animation = heading.animate(keyframes, { duration: 360, easing: "cubic-bezier(.2, .65, .35, 1)" });
        running.set(heading, animation);
        const release = () => {
          if (running.get(heading) === animation) running.delete(heading);
        };
        void animation.finished.then(release, release);
      }
    }, { threshold: 0, rootMargin: `-${headerInset}px 0px ${revealLead}px 0px` });

    headings.forEach(heading => {
      if (heading.getBoundingClientRect().top >= window.innerHeight) awaitingEntry.add(heading);
      observer.observe(heading);
    });
    return () => {
      active = false;
      observer.disconnect();
      running.forEach(animation => animation.cancel());
      running.clear();
      awaitingEntry.clear();
    };
  }, [motion, pathname]);

  return null;
}
