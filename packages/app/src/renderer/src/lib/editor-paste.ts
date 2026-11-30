/**
 * Rich paste sources use `<br>` or block elements for lines the learner sees as
 * separate writing blocks. The editor has no hard-break node, so convert those
 * boundaries into real paragraphs and keep line order. Formatting is not part
 * of Sema's prose surface; the pasted words are.
 */
const BLOCK_TAGS = new Set([
  'ADDRESS',
  'ARTICLE',
  'ASIDE',
  'BLOCKQUOTE',
  'DIV',
  'FIGCAPTION',
  'FIGURE',
  'FOOTER',
  'H1',
  'H2',
  'H3',
  'H4',
  'H5',
  'H6',
  'HEADER',
  'LI',
  'MAIN',
  'NAV',
  'OL',
  'P',
  'PRE',
  'SECTION',
  'TABLE',
  'TBODY',
  'TD',
  'TFOOT',
  'TH',
  'THEAD',
  'TR',
  'UL'
])

function escapeHtml(value: string): string {
  return value.replace(/[&<>"]/gu, (character) => {
    switch (character) {
      case '&':
        return '&amp;'
      case '<':
        return '&lt;'
      case '>':
        return '&gt;'
      default:
        return '&quot;'
    }
  })
}

export function pastedHtmlToParagraphs(html: string): string {
  const parsed = new DOMParser().parseFromString(html, 'text/html')
  const paragraphs: string[] = []
  let current = ''

  function flush(): void {
    const text = current.replace(/\s+/gu, ' ').trim()
    if (text) paragraphs.push(text)
    current = ''
  }

  function walk(node: Node): void {
    if (node.nodeType === Node.TEXT_NODE) {
      const parts = (node.textContent ?? '').split(/\r\n?|\n/u)
      parts.forEach((part, index) => {
        if (index > 0) flush()
        current += part
      })
      return
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return

    const element = node as HTMLElement
    const tag = element.tagName.toUpperCase()
    if (tag === 'BR') {
      flush()
      return
    }
    if (BLOCK_TAGS.has(tag)) {
      flush()
      for (const child of element.childNodes) walk(child)
      flush()
      return
    }
    for (const child of element.childNodes) walk(child)
  }

  for (const child of parsed.body.childNodes) walk(child)
  flush()

  return paragraphs.map((text) => `<p>${escapeHtml(text)}</p>`).join('')
}
