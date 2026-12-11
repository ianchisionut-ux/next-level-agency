"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";
import { publicMotionAllowed, usePublicMotion } from "@/lib/public-transitions";

const alreadyAnimated = "[data-reveal], .nl-hero, [hidden], [aria-hidden='true']";
const awaitingReveal = "nl-heading-awaiting";
const visibleFraction = 0.28;
const keyframes: Keyframe[] = [
  { opacity: 0.08, translate: "0 30px" },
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
    const running = new Map<HTMLElement, Animation>();
    const headerInset = Math.max(0, Math.min(Math.ceil(header.getBoundingClientRect().bottom), Math.floor(window.innerHeight / 3)));
    const observer = new IntersectionObserver(entries => {
      if (!active || !publicMotionAllowed()) return;
      for (const entry of entries) {
        const heading = entry.target as HTMLElement;
        if (!heading.isConnected) continue;
        // Rearm after scrolling back above a heading, keeping visible text stable.
        if (!entry.isIntersecting && entry.boundingClientRect.top >= (entry.rootBounds?.bottom ?? window.innerHeight)) {
          heading.classList.add(awaitingReveal);
          running.get(heading)?.cancel();
          running.delete(heading);
          continue;
        }
        if (!entry.isIntersecting || !heading.classList.contains(awaitingReveal)) continue;
        const viewportHeight = entry.rootBounds?.height ?? window.innerHeight;
        const tallHeading = entry.boundingClientRect.height * visibleFraction > viewportHeight;
        if (!tallHeading && entry.intersectionRatio < visibleFraction) continue;
        heading.classList.remove(awaitingReveal);
        if (heading.matches(":focus-within")) continue;
        const animation = heading.animate(keyframes, { duration: 820, easing: "cubic-bezier(.25, .48, .38, 1)" });
        running.set(heading, animation);
        const release = () => {
          if (running.get(heading) === animation) running.delete(heading);
        };
        void animation.finished.then(release, release);
      }
    }, { threshold: [0, visibleFraction], rootMargin: `-${headerInset}px 0px -16px 0px` });

    headings.forEach(heading => {
      if (heading.getBoundingClientRect().top >= window.innerHeight) heading.classList.add(awaitingReveal);
      observer.observe(heading);
    });
    return () => {
      active = false;
      observer.disconnect();
      running.forEach(animation => animation.cancel());
      running.clear();
      headings.forEach(heading => heading.classList.remove(awaitingReveal));
    };
  }, [motion, pathname]);

  return null;
}
