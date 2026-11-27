import { describe, expect, it } from 'vitest'
import { invalidFeedbackFields, isLanguageLabel } from './feedback-language'

describe('language-label placeholder detection', () => {
  it('recognizes the endonym, English name, and combined prompt label', () => {
    for (const label of ['简体中文', 'Chinese (Simplified)', 'Chinese (Simplified) (简体中文)']) {
      expect(isLanguageLabel(label)).toBe(true)
    }
  })

  it('recognizes labels for other languages and written varieties', () => {
    expect(isLanguageLabel('English')).toBe(true)
    expect(isLanguageLabel('日本語')).toBe(true)
    expect(isLanguageLabel('British English')).toBe(true)
  })

  it('ignores whitespace and case differences without matching substrings', () => {
    expect(isLanguageLabel('  Chinese   (SIMPLIFIED)  ')).toBe(true)
    expect(isLanguageLabel('请用简体中文解释。')).toBe(false)
    expect(isLanguageLabel('The article is needed here.')).toBe(false)
  })

  it('names every placeholder field in one feedback output', () => {
    expect(
      invalidFeedbackFields({
        summaryL1: '简体中文',
        issues: [
          {
            category: '时态',
            explanationL1: '简体中文'
          },
          {
            category: 'English',
            explanationL1: '这里指具体的一家店。'
          }
        ]
      })
    ).toEqual(['summaryL1', 'issues.0.explanationL1', 'issues.1.category'])
  })
})
