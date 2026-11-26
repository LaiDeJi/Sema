import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { Button } from './button'

describe('shared Button semantics', () => {
  it('defaults a native button to type="button"', () => {
    expect(renderToStaticMarkup(<Button>Save</Button>)).toContain('type="button"')
  })

  it('keeps an explicit submit for a real form submission', () => {
    expect(renderToStaticMarkup(<Button type="submit">Save</Button>)).toContain('type="submit"')
  })

  it('does not impose a type on an asChild link', () => {
    const html = renderToStaticMarkup(
      <Button asChild>
        <a href="/docs">Docs</a>
      </Button>
    )
    expect(html).toContain('<a')
    expect(html).not.toContain('type=')
  })
})
