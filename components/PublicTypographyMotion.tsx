"use client";

import { useEffect, useRef } from "react";
import { usePathname } from "next/navigation";
import { publicMotionAllowed, usePublicMotion } from "@/lib/public-transitions";

const alreadyAnimated = "[data-reveal], .nl-hero, [hidden], [aria-hidden='true']";
const keyframes: Keyframe[] = [
  { opacity: 0.45, translate: "0 14px" },
  { opacity: 1, translate: "0 0" },
];

export default function PublicTypographyMotion() {
  const pathname = usePathname();
  const motion = usePublicMotion();
  const seen = useRef(new WeakSet<HTMLElement>());

  useEffect(() => {
    if (!motion || typeof IntersectionObserver !== "function" || typeof HTMLElement.prototype.animate !== "function") return;
    if (!document.querySelector(".public-marketing-header")) return;

    const headings = [...document.querySelectorAll<HTMLElement>("main h1, main h2")].filter(heading => {
      if (seen.current.has(heading) || heading.closest(alreadyAnimated)) return false;
      const bounds = heading.getBoundingClientRect();
      // Respect the first paint and restored scroll position; only watch headings below them.
      if (bounds.top < window.innerHeight) {
        seen.current.add(heading);
        return false;
      }
      return true;
    });
    if (headings.length === 0) return;

    let active = true;
    const running = new Set<Animation>();
    const observer = new IntersectionObserver(entries => {
      if (!active || !publicMotionAllowed()) return;
      for (const entry of entries) {
        if (!entry.isIntersecting || entry.intersectionRatio < 0.12) continue;
        const heading = entry.target as HTMLElement;
        observer.unobserve(heading);
        if (seen.current.has(heading) || !heading.isConnected) continue;
        seen.current.add(heading);
        const animation = heading.animate(keyframes, { duration: 540, easing: "cubic-bezier(.16, 1, .3, 1)" });
        running.add(animation);
        const release = () => running.delete(animation);
        void animation.finished.then(release, release);
      }
    }, { threshold: 0.12, rootMargin: "0px 0px -20px 0px" });

    headings.forEach(heading => observer.observe(heading));
    return () => {
      active = false;
      observer.disconnect();
      running.forEach(animation => animation.cancel());
      running.clear();
    };
  }, [motion, pathname]);

  return null;
}
