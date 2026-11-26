/** One place for the JS-driven scroll preference, matching the CSS rule. */
export function scrollBehaviorFor(reduceMotion: boolean): ScrollBehavior {
  return reduceMotion ? 'auto' : 'smooth'
}

/** The current window's preference, safe outside a browser (tests, SSR). */
export function preferredScrollBehavior(): ScrollBehavior {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return 'smooth'
  return scrollBehaviorFor(window.matchMedia('(prefers-reduced-motion: reduce)').matches)
}
