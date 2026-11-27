export interface ScrollBounds {
  containerTop: number
  containerBottom: number
  targetTop: number
  targetBottom: number
  scrollTop: number
  maxScrollTop: number
}

export interface ScrollInsets {
  top?: number
  bottom?: number
}

/**
 * How far to scroll a container so the target is centered inside its safe
 * area. The result is clamped to the container's real scroll range: a target
 * near the top or bottom is shown as far as the scroller allows, and a target
 * taller than the safe area aligns to its top.
 */
export function centeredScrollDelta(bounds: ScrollBounds, insets: ScrollInsets = {}): number {
  const top = bounds.containerTop + (insets.top ?? 0)
  const bottom = bounds.containerBottom - (insets.bottom ?? 0)
  const targetHeight = bounds.targetBottom - bounds.targetTop
  const safeCenter = (top + bottom) / 2
  const desired =
    targetHeight >= bottom - top
      ? bounds.targetTop - top
      : bounds.targetTop + targetHeight / 2 - safeCenter

  const minDelta = -bounds.scrollTop
  const maxDelta = bounds.maxScrollTop - bounds.scrollTop
  const rounded = Math.round(Math.min(Math.max(desired, minDelta), maxDelta))
  return rounded === 0 ? 0 : rounded
}

/** Scrolls the container itself, so nested scrollers are not disturbed. */
export function scrollIntoCenterWithin(
  container: HTMLElement,
  target: HTMLElement,
  behavior: ScrollBehavior,
  insets: ScrollInsets = {}
): void {
  const viewport = container.getBoundingClientRect()
  const rect = target.getBoundingClientRect()
  const delta = centeredScrollDelta(
    {
      containerTop: viewport.top,
      containerBottom: viewport.bottom,
      targetTop: rect.top,
      targetBottom: rect.bottom,
      scrollTop: container.scrollTop,
      maxScrollTop: Math.max(0, container.scrollHeight - container.clientHeight)
    },
    insets
  )
  if (delta !== 0) container.scrollBy({ top: delta, behavior })
}
