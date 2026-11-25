export const SCROLL_EDGE_ATTRIBUTE = 'data-scroll-edge'
export const SCROLL_EDGE_TOLERANCE = 1

export type ScrollEdge = 'top' | 'bottom'

/** The vertical edge a container rests on, or null when it is scrollable in the middle. */
export function scrollEdge(
  scrollTop: number,
  clientHeight: number,
  scrollHeight: number,
  tolerance = SCROLL_EDGE_TOLERANCE
): ScrollEdge | null {
  const max = scrollHeight - clientHeight
  if (max <= tolerance) return null
  if (scrollTop <= tolerance) return 'top'
  if (scrollTop >= max - tolerance) return 'bottom'
  return null
}

/**
 * One delegated listener keeps every current and future scroll surface honest:
 * the WebKit thumb is hidden while the container sits at either vertical edge,
 * and returns in the middle. The attribute is also the smoke-test seam.
 */
export function installScrollEdgeHiding(view: Window): () => void {
  const doc = view.document
  const lastEdge = new WeakMap<Element, ScrollEdge | null>()
  const observed = new WeakSet<Element>()
  const resizeObserver = new ResizeObserver(() => schedule())
  let frame: number | null = null

  function sync(element: Element): void {
    if (!(element instanceof HTMLElement)) return
    const edge = scrollEdge(element.scrollTop, element.clientHeight, element.scrollHeight)
    if (lastEdge.get(element) === edge) return
    lastEdge.set(element, edge)
    if (edge) element.setAttribute(SCROLL_EDGE_ATTRIBUTE, edge)
    else element.removeAttribute(SCROLL_EDGE_ATTRIBUTE)
  }

  function scan(): void {
    for (const element of doc.querySelectorAll<HTMLElement>('*')) {
      if (
        element.scrollHeight > element.clientHeight + SCROLL_EDGE_TOLERANCE ||
        element.hasAttribute(SCROLL_EDGE_ATTRIBUTE)
      ) {
        if (!observed.has(element)) {
          observed.add(element)
          resizeObserver.observe(element)
        }
        sync(element)
      }
    }
  }

  function schedule(): void {
    if (frame !== null) return
    frame = view.requestAnimationFrame(() => {
      frame = null
      scan()
    })
  }

  const onScroll = (event: Event): void => {
    sync(event.target as Element)
  }
  const onResize = (): void => schedule()
  const observer = new MutationObserver((records) => {
    if (records.some((record) => record.type === 'childList')) schedule()
  })

  doc.addEventListener('scroll', onScroll, true)
  view.addEventListener('resize', onResize)
  observer.observe(doc.body, { childList: true, subtree: true })
  schedule()

  return () => {
    doc.removeEventListener('scroll', onScroll, true)
    view.removeEventListener('resize', onResize)
    observer.disconnect()
    resizeObserver.disconnect()
    if (frame !== null) view.cancelAnimationFrame(frame)
  }
}
