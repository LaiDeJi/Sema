import { describe, expect, it } from 'vitest'
import {
  invalidFeedbackFields,
  isLanguageLabel,
  isPlaceholderFeedbackText
} from './feedback-language'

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

describe('placeholder and meta-prose detection', () => {
  it('rejects the observed test / x / 请确认字段名 payload field by field', () => {
    expect(
      invalidFeedbackFields({
        summaryL1: 'test',
        issues: [
          {
            category: '时态',
            explanationL1: '请确认字段名'
          },
          {
            category: '用词',
            explanationL1: 'x'
          }
        ]
      })
    ).toEqual(['summaryL1', 'issues.0.explanationL1', 'issues.1.explanationL1'])
  })

  it('accepts normal prose even when it mentions a test, a letter, or a field', () => {
    const feedback = {
      summaryL1: 'The test sentence is clear, but the middle paragraph needs a stronger link.',
      issues: [
        {
          category: '时态',
          explanationL1: '这里需要用过去式，因为动作发生在昨天。'
        },
        {
          category: '用词',
          explanationL1: 'The letter x in the formula is a variable, not a typo.'
        },
        {
          category: '衔接',
          explanationL1: 'Please test the water before you drink it.'
        }
      ]
    }
    expect(invalidFeedbackFields(feedback)).toEqual([])
  })

  it('rejects whole-field sentinels, field names, and meta instructions only', () => {
    for (const field of [
      'Test.',
      'x',
      'X',
      'xxx',
      'TODO',
      'placeholder',
      'lorem ipsum',
      'summaryL1',
      'issues[0].explanationL1',
      'issues.1.suggestedFix',
      'please confirm the field name',
      '请确认字段名',
      '请填写摘要',
      '字段名',
      '占位符',
      '待补充',
      '{{summary}}',
      '[placeholder]',
      '// TODO'
    ]) {
      expect(isPlaceholderFeedbackText(field), field).toBe(true)
    }

    for (const prose of [
      'Test your idea against the evidence in the second paragraph.',
      'Please confirm the field name appears in the next sentence.',
      '请确认字段名后面的例子是否准确。',
      'The word test is part of the quoted sentence, not a placeholder.',
      '字段名这个概念在这里用于说明表格的布局。'
    ]) {
      expect(isPlaceholderFeedbackText(prose), prose).toBe(false)
    }
  })

  it('never applies the prose check to quote or suggestedFix', () => {
    const payload = {
      summaryL1: '整体清楚，但有一处用词可以更准确。',
      issues: [
        {
          category: '用词',
          explanationL1: '这里的名词不够具体，换成指代更明确的词。',
          quote: 'x',
          suggestedFix: 'test'
        }
      ]
    }
    expect(invalidFeedbackFields(payload)).toEqual([])
  })
})
