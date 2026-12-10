import { defaultProfileDraft, type Appearance, type ProfileDraft } from '@sema/shared'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeAll, describe, expect, it } from 'vitest'
import i18n from '../../i18n'
import { applyLanguageSwap } from '../../lib/profile-language-swap'
import { ProfileFormScreen } from './profile-form-screen'

beforeAll(async () => {
  await i18n.changeLanguage('zh-CN')
})

const noop = (): void => {}

function draft(overrides: Partial<ProfileDraft> = {}): ProfileDraft {
  return { ...defaultProfileDraft('zh-CN'), name: '林', ...overrides }
}

function render(next: ProfileDraft, appearance: Appearance = 'system'): string {
  return renderToStaticMarkup(
    <ProfileFormScreen
      mode="add"
      draft={next}
      onDraftChange={noop}
      appearance={appearance}
      onAppearanceChange={() => Promise.resolve(true)}
      onBack={noop}
      onCreated={noop}
    />
  )
}

/** The opening tag of the button carrying `aria-label`, in either attribute order. */
function buttonTag(html: string, ariaLabel: string): string {
  const labelAt = html.indexOf(`aria-label="${ariaLabel}"`)
  const start = html.lastIndexOf('<button', labelAt)
  return html.slice(start, html.indexOf('>', start) + 1)
}

/** The swap outcome as the form hands it to `onDraftChange`. */
function swapped(next: ProfileDraft): ProfileDraft {
  const changes: ProfileDraft[] = []
  applyLanguageSwap(next, (changed) => changes.push(changed))
  expect(changes).toHaveLength(1)
  return changes[0]!
}

describe('profile language swap (#35)', () => {
  it('swaps the pair in the draft the form hands back', () => {
    const next = swapped(draft({ l1: 'zh-Hans', targetLanguage: 'en' }))

    expect(next.l1).toBe('en')
    expect(next.targetLanguage).toBe('zh-Hans')
  })

  it('resets the level to the new practice language default', () => {
    const next = swapped(draft({ l1: 'ko', targetLanguage: 'ja' }))

    expect(next.targetLanguage).toBe('ko')
    expect(next.level).toEqual({ framework: 'topik', level: '3' })
  })

  it.each(['ar', 'he'] as const)(
    'disables the swap with an endonym hint when %s cannot be a practice language',
    (l1) => {
      const html = render(draft({ l1, targetLanguage: 'en' }))
      const hint = l1 === 'ar' ? 'العربية暂不支持作为练习语言。' : 'עברית暂不支持作为练习语言。'

      expect(html).toContain(`title="${hint}"`)
      expect(buttonTag(html, '交换语言')).toMatch(/\sdisabled(?:=""|\s|>)/)
      expect(buttonTag(html, '交换语言')).toContain(`aria-describedby="`)

      const changes: ProfileDraft[] = []
      applyLanguageSwap(draft({ l1, targetLanguage: 'en' }), (changed) => changes.push(changed))
      expect(changes).toHaveLength(0)
    }
  )

  it('enables the swap with the localized label otherwise', () => {
    const html = render(draft({ l1: 'en', targetLanguage: 'zh-Hans' }))
    const tag = buttonTag(html, '交换语言')

    expect(tag).not.toMatch(/\sdisabled(?:=""|\s|>)/)
    expect(html).toContain('title="交换语言"')
  })
})

describe('profile written variety (ADR-0001)', () => {
  it('shows the variety picker only for languages with curated lists', () => {
    expect(render(draft({ targetLanguage: 'en' }))).toContain('方言')
    expect(render(draft({ targetLanguage: 'pt' }))).toContain('方言')
    expect(render(draft({ targetLanguage: 'ja' }))).not.toContain('方言')
  })

  it('drops the chosen variety when the practice language changes', () => {
    const next = swapped(draft({ l1: 'zh-Hans', targetLanguage: 'en', targetVariety: 'en-GB' }))

    expect(next.targetLanguage).toBe('zh-Hans')
    expect(next.targetVariety).toBeUndefined()
  })
})

describe('profile form Appearance (ADR-0008)', () => {
  it('shows the app-wide Appearance choice with the current value pressed', () => {
    const html = render(draft(), 'night')

    expect(html).toContain('外观')
    expect(html).toContain('所有档案共用这个外观。')
    expect(html).toMatch(/aria-pressed="true"[^>]*>夜间</)
  })
})
