import { proseAttributes } from '@sema/shared'
import type { JSX } from 'react'
import { useTranslation } from 'react-i18next'

// Placeholder document until TipTap + portable document storage land.
const SAMPLE_TEXT =
  'Last weekend I went to the new coffee shop near my apartment. It opened on a rainy morning, so there were only a few people inside. I ordered a latte and a piece of cake, and I sat near the window reading a book. An old classmate walked in — we had not seen each other for years.'

// Placeholder target until profiles land (#17). Prose lang/dir always derive
// from the profile, never from a hard-coded document language.
const SAMPLE_PROFILE = { targetLanguage: 'en' } as const
const SAMPLE_PROSE = proseAttributes(SAMPLE_PROFILE.targetLanguage)

const WORD_COUNT = SAMPLE_TEXT.split(/\s+/).filter(Boolean).length

export function EditorPane(): JSX.Element {
  const { t } = useTranslation()

  return (
    <section
      aria-label={t('editor.label')}
      className="min-w-0 flex-1 overflow-y-auto overscroll-contain"
    >
      <div className="mx-auto w-full max-w-[680px] px-11 pb-[110px] pt-[52px] max-[760px]:px-[22px] max-[760px]:pt-8">
        <p className="mb-3.5 text-[11.5px] tracking-[0.02em] text-ink-3">
          {t('editor.meta', { count: WORD_COUNT })}
        </p>
        <h1
          {...SAMPLE_PROSE}
          className="prose-script mb-[22px] text-[30px] font-medium tracking-[-0.005em] text-balance max-[760px]:text-[24px]"
        >
          A Late Latte
        </h1>
        <p className="-mt-1.5 mb-[26px] text-[12.5px] tracking-[0.01em] text-ink-3">
          <span className="me-[7px] text-[10.5px] tracking-[0.1em]">{t('editor.topicLabel')}</span>
          <span {...SAMPLE_PROSE} className="prose-script italic text-ink-2">
            Describe a weekend experience you remember well. (80–120 words)
          </span>
        </p>
        <p {...SAMPLE_PROSE} className="prose-doc">
          {SAMPLE_TEXT}
        </p>
      </div>
    </section>
  )
}
