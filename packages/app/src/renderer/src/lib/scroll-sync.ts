/**
 * Scroll sync for the goal-level pane's two manuscript columns (docs/adr/0004).
 *
 * Each column keeps its own scroll height, so the shared position is a
 * fraction rather than a pixel offset. The component only applies a mirrored
 * position while one column is being driven by the reader (pointer, wheel,
 * touch, or focus); this module stays pure and DOM-free.
 */
export interface ScrollBox {
  scrollTop: number
  scrollHeight: number
  clientHeight: number
}

/** The greatest scrollTop a box can reach; 0 when it does not scroll. */
export function maxScrollTop(box: ScrollBox): number {
  return Math.max(0, box.scrollHeight - box.clientHeight)
}

/** Clamped 0–1 position of the box inside its own scroll range. */
export function scrollFraction(box: ScrollBox): number {
  const max = maxScrollTop(box)
  if (max <= 0) return 0
  return Math.min(1, Math.max(0, box.scrollTop / max))
}

/** The target's scrollTop at the source's current fraction. */
export function mirroredScrollTop(source: ScrollBox, target: ScrollBox): number {
  return Math.round(scrollFraction(source) * maxScrollTop(target))
}
