// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import i18n from '../../i18n'
import { CONGRATS_DURATION_MS, CongratsView } from './congrats-view'

beforeAll(async () => {
  await i18n.changeLanguage('zh-CN')
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

describe('clean-check congratulations view', () => {
  it('fills the workspace below the top bar with the settled clean-check copy', () => {
    const html = renderToStaticMarkup(<CongratsView onDone={() => undefined} />)
    expect(html).toContain('data-congrats-view')
    expect(html).toContain('absolute')
    expect(html).toContain('inset-0')
    expect(html).toContain('bg-desk')
    expect(html).toContain('overflow-hidden')
    expect(html).not.toContain('pointer-events-none')
    expect(html).not.toContain('fixed')
    expect(html).toContain('role="status"')
    expect(html).toContain('aria-live="polite"')
    expect(html).toContain('没有发现问题')
    expect(html).toContain('这篇检查通过，继续写下去。')
  })

  it('draws ink and grey confetti, never the improvement green or issue red', () => {
    const html = renderToStaticMarkup(<CongratsView onDone={() => undefined} />)
    expect(html.match(/class="congrats-particle"/g)).toHaveLength(12)
    expect(html.match(/data-tone="grey"/g)).toHaveLength(6)
    expect(html).not.toContain('improve-inserted')
    expect(html).not.toContain('feedback')
  })

  it('removes itself after three seconds', () => {
    expect(CONGRATS_DURATION_MS).toBe(3000)
    vi.useFakeTimers()
    const onDone = vi.fn()
    render(<CongratsView onDone={onDone} />)

    act(() => {
      vi.advanceTimersByTime(2999)
    })
    expect(onDone).not.toHaveBeenCalled()

    act(() => {
      vi.advanceTimersByTime(1)
    })
    expect(onDone).toHaveBeenCalledTimes(1)
  })

  it('dismisses early on a click anywhere on the view', () => {
    const onDone = vi.fn()
    render(<CongratsView onDone={onDone} />)

    fireEvent.click(screen.getByText('没有发现问题'))

    expect(onDone).toHaveBeenCalledTimes(1)
  })

  it('dismisses early on Escape', () => {
    const onDone = vi.fn()
    render(<CongratsView onDone={onDone} />)

    fireEvent.keyDown(window, { key: 'Escape' })

    expect(onDone).toHaveBeenCalledTimes(1)
  })

  it('ignores other keys', () => {
    const onDone = vi.fn()
    render(<CongratsView onDone={onDone} />)

    fireEvent.keyDown(window, { key: 'Enter' })

    expect(onDone).not.toHaveBeenCalled()
  })
})
