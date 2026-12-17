/** True when the user asked the system for less motion; animations then jump instead of gliding. */
function prefersReducedMotion(): boolean {
    return typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/** The length of a canvas animation in milliseconds: none under reduced motion. */
export const motionDuration = (ms: number): number => (prefersReducedMotion() ? 0 : ms);
