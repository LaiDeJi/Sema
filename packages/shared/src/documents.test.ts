import { describe, expect, it } from 'vitest'
import {
  DOCUMENT_TARGET_MAX,
  DOCUMENT_TARGET_MIN,
  DocumentCreateDraftSchema,
  DocumentFromTopicDraftSchema,
  DocumentSchema,
  DocumentVersionSchema,
  clampDocumentTarget,
  reviewKindOf,
  reviewModeOf,
  countWritingUnits,
  emptyWorkingDocument,
  extractTextFromTipTap,
  normalizeTipTapHardBreaks,
  type TipTapNode
} from './documents'

const validDocument = {
  schemaVersion: 1 as const,
  id: 'd1',
  meta: {
    title: 'A Late Latte',
    kind: 'free' as const,
    targetWords: 100,
    unit: 'word' as const,
    createdAt: '2026-11-21T08:00:00.000Z',
    updatedAt: '2026-11-21T08:05:00.000Z'
  },
  working: {
    type: 'doc' as const,
    content: [
      {
        type: 'paragraph',
        content: [{ type: 'text', text: 'Last weekend I went to a coffee shop.' }]
      }
    ]
  },
  versions: []
}

const validVersion = {
  id: 'v1',
  documentId: 'd1',
  reviewedAt: '2026-11-21T08:10:00.000Z',
  text: 'Last weekend I go to a coffee shop.',
  issues: [
    {
      id: 'i1',
      quote: 'go',
      start: 15,
      end: 17,
      category: '时态',
      suggestedFix: 'went',
      explanationL1: '上周末的事用过去时。'
    }
  ],
  summaryL1: '整体清楚，问题集中在过去时。',
  estimatedLevel: { framework: 'cefr' as const, level: 'B1' },
  wordCount: 7,
  model: 'deepseek-chat',
  elapsedMs: 4200
}

describe('document version', () => {
  it('is one flat, self-contained snapshot with model and effort provenance', () => {
    expect(DocumentVersionSchema.parse(validVersion)).toEqual(validVersion)
    expect(DocumentVersionSchema.parse({ ...validVersion, effort: 'medium' }).effort).toBe('medium')
    // Provider-defined ids beyond low/medium/high are kept verbatim as provenance.
    expect(DocumentVersionSchema.parse({ ...validVersion, effort: 'xhigh' }).effort).toBe('xhigh')
  })

  it('requires the framework-qualified estimate and the model fields', () => {
    expect(
      DocumentVersionSchema.safeParse({
        ...validVersion,
        estimatedLevel: 'B1'
      }).success
    ).toBe(false)
    const withoutModel: Record<string, unknown> = { ...validVersion }
    delete withoutModel['model']
    expect(DocumentVersionSchema.safeParse(withoutModel).success).toBe(false)
    const withoutElapsed: Record<string, unknown> = { ...validVersion }
    delete withoutElapsed['elapsedMs']
    expect(DocumentVersionSchema.safeParse(withoutElapsed).success).toBe(false)
  })

  it('stores versions on the document as typed records, not unknown values', () => {
    const parsed = DocumentSchema.parse({ ...validDocument, versions: [validVersion] })
    expect(parsed.versions[0]?.id).toBe('v1')
    expect(parsed.versions[0]?.estimatedLevel?.framework).toBe('cefr')
    expect(DocumentSchema.safeParse({ ...validDocument, versions: [{ id: 'v1' }] }).success).toBe(
      false
    )
  })
})

describe('document version modes', () => {
  it('treats a legacy version without a mode as a full correctness review', () => {
    const parsed = DocumentVersionSchema.parse(validVersion)
    expect(parsed.mode).toBeUndefined()
    expect(reviewModeOf(parsed)).toBe('correctness')
    expect(reviewKindOf(parsed)).toBe('full')
  })

  it('parses an improvement version without correctness-only fields', () => {
    const parsed = DocumentVersionSchema.parse({
      id: 'v2',
      documentId: 'd1',
      reviewedAt: '2026-11-21T08:20:00.000Z',
      mode: 'improvement',
      text: 'Last weekend I go to a coffee shop.',
      issues: [],
      wordCount: 8,
      model: 'deepseek-chat',
      elapsedMs: 900,
      improvement: {
        text: 'Last weekend I went to a coffee shop.',
        notesL1: ['过去时保持一致。', '句子结构清楚。', '地点更具体。'],
        goalLevel: { framework: 'cefr', level: 'B1' }
      }
    })

    expect(reviewModeOf(parsed)).toBe('improvement')
    expect(parsed.summaryL1).toBeUndefined()
    expect(parsed.estimatedLevel).toBeUndefined()
    expect(parsed.improvement?.notesL1).toHaveLength(3)
  })

  it('keeps notesWithheld optional for old and new improvement versions', () => {
    const base = {
      id: 'v2',
      documentId: 'd1',
      reviewedAt: '2026-11-21T08:20:00.000Z',
      mode: 'improvement' as const,
      text: 'Last weekend I go to a coffee shop.',
      issues: [],
      wordCount: 8,
      model: 'deepseek-chat',
      elapsedMs: 900,
      improvement: {
        text: 'Last weekend I went to a coffee shop.',
        notesL1: ['过去时保持一致。'],
        goalLevel: { framework: 'cefr' as const, level: 'B1' }
      }
    }

    expect(DocumentVersionSchema.parse(base).improvement?.notesWithheld).toBeUndefined()
    expect(
      DocumentVersionSchema.parse({
        ...base,
        improvement: { ...base.improvement, notesWithheld: 2 }
      }).improvement?.notesWithheld
    ).toBe(2)
  })

  it('keeps an optional re-run reason for old and new improvement versions', () => {
    const base = {
      id: 'v2',
      documentId: 'd1',
      reviewedAt: '2026-11-21T08:20:00.000Z',
      mode: 'improvement' as const,
      text: 'Last weekend I go to a coffee shop.',
      issues: [],
      wordCount: 8,
      model: 'deepseek-chat',
      elapsedMs: 900,
      improvement: {
        text: 'Last weekend I went to a coffee shop.',
        notesL1: ['过去时保持一致。'],
        goalLevel: { framework: 'cefr' as const, level: 'B1' }
      }
    }

    expect(DocumentVersionSchema.parse(base).improvement?.reason).toBeUndefined()
    expect(
      DocumentVersionSchema.parse({
        ...base,
        improvement: { ...base.improvement, reason: '  更正式一些  ' }
      }).improvement?.reason
    ).toBe('更正式一些')
    expect(
      DocumentVersionSchema.safeParse({
        ...base,
        improvement: { ...base.improvement, reason: '   ' }
      }).success
    ).toBe(false)
    expect(
      DocumentVersionSchema.safeParse({
        ...base,
        improvement: { ...base.improvement, reason: 'x'.repeat(201) }
      }).success
    ).toBe(false)
  })

  it('refuses an improvement that carries issues or misses its narrative', () => {
    expect(
      DocumentVersionSchema.safeParse({
        ...validVersion,
        mode: 'improvement',
        summaryL1: undefined,
        estimatedLevel: undefined,
        issues: [validVersion.issues[0]]
      }).success
    ).toBe(false)
    expect(
      DocumentVersionSchema.safeParse({
        ...validVersion,
        mode: 'improvement',
        summaryL1: undefined,
        estimatedLevel: undefined,
        issues: []
      }).success
    ).toBe(false)
  })

  it('still requires a summary and estimate on a correctness version', () => {
    expect(DocumentVersionSchema.safeParse({ ...validVersion, summaryL1: undefined }).success).toBe(
      false
    )
    expect(
      DocumentVersionSchema.safeParse({ ...validVersion, estimatedLevel: undefined }).success
    ).toBe(false)
  })
})

describe('writing unit counting', () => {
  it('counts whitespace-delimited words across mixed scripts', () => {
    expect(countWritingUnits('Last weekend I wrote 三个字 today.', 'word')).toBe(6)
  })

  it('ignores runs of whitespace and blank text', () => {
    expect(countWritingUnits('  one\n\ttwo   three  ', 'word')).toBe(3)
    expect(countWritingUnits(' \n\t ', 'word')).toBe(0)
  })

  it('counts non-whitespace code points for CJK character scripts', () => {
    // Punctuation is a non-whitespace code point, so it counts too.
    expect(countWritingUnits('我 写 了 三 句 话。', 'character')).toBe(7)
    expect(countWritingUnits('日本語の文章', 'character')).toBe(6)
  })

  it('counts an astral character once and ignores its surrounding whitespace', () => {
    expect(countWritingUnits('a 😀', 'character')).toBe(2)
    expect(countWritingUnits('  😀  ', 'character')).toBe(1)
  })
})

describe('TipTap text extraction', () => {
  it('joins block content with newlines and keeps inline marks flat', () => {
    const doc = {
      type: 'doc' as const,
      content: [
        {
          type: 'paragraph',
          content: [
            { type: 'text', text: 'Last' },
            { type: 'text', text: ' weekend', marks: [{ type: 'bold' }] }
          ]
        },
        { type: 'paragraph', content: [{ type: 'text', text: 'I went.' }] }
      ]
    }

    expect(extractTextFromTipTap(doc)).toBe('Last weekend\nI went.')
  })

  it('keeps hard breaks as newlines and reads nested block content once', () => {
    const doc = {
      type: 'doc' as const,
      content: [
        {
          type: 'bulletList',
          content: [
            {
              type: 'listItem',
              content: [
                {
                  type: 'paragraph',
                  content: [
                    { type: 'text', text: 'first' },
                    { type: 'hardBreak' },
                    { type: 'text', text: 'second' }
                  ]
                }
              ]
            }
          ]
        }
      ]
    }

    expect(extractTextFromTipTap(doc)).toBe('first\nsecond')
  })

  it('returns an empty string for the blank draft and for missing input', () => {
    expect(extractTextFromTipTap(emptyWorkingDocument())).toBe('')
    expect(extractTextFromTipTap(null)).toBe('')
  })
})

describe('TipTap hard-break normalization', () => {
  const legacy = {
    type: 'doc' as const,
    content: [
      {
        type: 'paragraph',
        attrs: { textAlign: 'left' },
        content: [
          { type: 'text', text: 'First line', marks: [{ type: 'bold' }] },
          { type: 'hardBreak' },
          { type: 'text', text: ' second line' },
          { type: 'hardBreak' },
          { type: 'hardBreak' },
          { type: 'text', text: 'third line' }
        ]
      },
      {
        type: 'bulletList',
        content: [
          {
            type: 'listItem',
            content: [
              {
                type: 'paragraph',
                content: [
                  { type: 'text', text: 'item one' },
                  { type: 'hardBreak' },
                  { type: 'text', text: 'item two' }
                ]
              }
            ]
          }
        ]
      }
    ]
  }

  function hardBreakCount(node: TipTapNode): number {
    return (
      (node.type === 'hardBreak' ? 1 : 0) +
      (node.content ?? []).reduce((total, child) => total + hardBreakCount(child), 0)
    )
  }

  it('splits every paragraph at hard breaks while preserving text, marks and nesting', () => {
    const beforeText = extractTextFromTipTap(legacy)
    const normalized = normalizeTipTapHardBreaks(legacy)

    expect(hardBreakCount(normalized)).toBe(0)
    expect(extractTextFromTipTap(normalized)).toBe(beforeText)
    expect(normalized.content?.map((node) => node.type)).toEqual([
      'paragraph',
      'paragraph',
      'paragraph',
      'paragraph',
      'bulletList'
    ])
    expect(normalized.content?.[0]).toEqual({
      type: 'paragraph',
      attrs: { textAlign: 'left' },
      content: [{ type: 'text', text: 'First line', marks: [{ type: 'bold' }] }]
    })
    expect(normalized.content?.[1]).toEqual({
      type: 'paragraph',
      attrs: { textAlign: 'left' },
      content: [{ type: 'text', text: ' second line' }]
    })
    // A run of two hard breaks leaves one genuinely empty visible line.
    expect(normalized.content?.[2]).toEqual({ type: 'paragraph', attrs: { textAlign: 'left' } })
    expect(normalized.content?.[3]).toEqual({
      type: 'paragraph',
      attrs: { textAlign: 'left' },
      content: [{ type: 'text', text: 'third line' }]
    })
    expect(normalized.content?.[4]).toEqual({
      type: 'bulletList',
      content: [
        {
          type: 'listItem',
          content: [
            {
              type: 'paragraph',
              content: [{ type: 'text', text: 'item one' }]
            },
            {
              type: 'paragraph',
              content: [{ type: 'text', text: 'item two' }]
            }
          ]
        }
      ]
    })
  })

  it('is idempotent and never mutates the stored document', () => {
    const snapshot = JSON.stringify(legacy)
    const once = normalizeTipTapHardBreaks(legacy)
    const twice = normalizeTipTapHardBreaks(once)

    expect(JSON.stringify(legacy)).toBe(snapshot)
    expect(twice).toEqual(once)
    expect(normalizeTipTapHardBreaks(normalizeTipTapHardBreaks(twice))).toEqual(twice)
  })

  it('leaves a document with no hard breaks structurally unchanged', () => {
    const current = {
      type: 'doc' as const,
      content: [
        { type: 'paragraph', content: [{ type: 'text', text: 'one' }] },
        { type: 'paragraph', content: [{ type: 'text', text: 'two' }] }
      ]
    }

    expect(normalizeTipTapHardBreaks(current)).toEqual(current)
  })
})

describe('document contract', () => {
  it('parses a free document with meta, working and the versions slot', () => {
    const parsed = DocumentSchema.parse(validDocument)

    expect(parsed.meta).toEqual(validDocument.meta)
    expect(parsed.working).toEqual(validDocument.working)
    expect(parsed.versions).toEqual([])
  })

  it('accepts a practice document with a scenario and character unit', () => {
    const parsed = DocumentSchema.parse({
      ...validDocument,
      meta: {
        ...validDocument.meta,
        kind: 'practice',
        scenarioId: 'daily',
        targetWords: 150,
        unit: 'character'
      }
    })

    expect(parsed.meta.kind).toBe('practice')
    expect(parsed.meta.scenarioId).toBe('daily')
    expect(parsed.meta.unit).toBe('character')
  })

  it('drops legacy per-writing run keys instead of storing them', () => {
    // Old drafts may still carry these keys. The app-wide connection now owns
    // model and effort; a parsed document must not carry the stale overrides.
    const parsed = DocumentSchema.parse({
      ...validDocument,
      meta: {
        ...validDocument.meta,
        modelId: 'qwen3-max',
        effort: 'extreme'
      }
    })

    expect(parsed.meta).not.toHaveProperty('modelId')
    expect(parsed.meta).not.toHaveProperty('effort')
  })

  it('rejects a target outside the settled 20-2000 range', () => {
    for (const targetWords of [DOCUMENT_TARGET_MIN - 1, DOCUMENT_TARGET_MAX + 1]) {
      const result = DocumentSchema.safeParse({
        ...validDocument,
        meta: { ...validDocument.meta, targetWords }
      })
      expect(result.success).toBe(false)
    }
  })

  it('rejects an unknown kind, a bare unit and a missing versions slot', () => {
    expect(
      DocumentSchema.safeParse({
        ...validDocument,
        meta: { ...validDocument.meta, kind: 'essay' }
      }).success
    ).toBe(false)
    expect(
      DocumentSchema.safeParse({
        ...validDocument,
        meta: { ...validDocument.meta, unit: '词' }
      }).success
    ).toBe(false)

    const withoutVersions: Record<string, unknown> = { ...validDocument }
    delete withoutVersions['versions']
    expect(DocumentSchema.safeParse(withoutVersions).success).toBe(false)
  })

  it('parses a creation draft without a title and trims a supplied one', () => {
    const parsed = DocumentCreateDraftSchema.parse({
      kind: 'free',
      targetWords: 100
    })
    expect(parsed).toEqual({ kind: 'free', targetWords: 100 })

    expect(
      DocumentCreateDraftSchema.parse({ title: '  A Late Latte  ', kind: 'free', targetWords: 100 })
        .title
    ).toBe('A Late Latte')
  })

  it('carries the topic candidate and the panel’s final title and target', () => {
    const candidate = {
      key: 'topic-1',
      title: 'A morning at the market',
      prompt: 'Describe a morning at a busy market.',
      scenarioId: 'daily' as const,
      focusCategory: '时态',
      whyL1: '用日常叙事练过去时。',
      starter: { text: 'I had arrived early.', glossL1: '我到得很早。' },
      targetWords: 100,
      unit: 'word' as const
    }
    const parsed = DocumentFromTopicDraftSchema.parse({
      title: 'My market morning',
      targetWords: 150,
      generatedAt: '2026-11-22T08:00:00.000Z',
      candidate
    })

    expect(parsed.title).toBe('My market morning')
    expect(parsed.targetWords).toBe(150)
    expect(parsed.generatedAt).toBe('2026-11-22T08:00:00.000Z')
    expect(parsed.candidate.key).toBe('topic-1')
  })

  it('requires a topic candidate and a generated-at time', () => {
    expect(DocumentFromTopicDraftSchema.safeParse({ targetWords: 100 }).success).toBe(false)
    expect(
      DocumentFromTopicDraftSchema.safeParse({
        targetWords: 100,
        candidate: {
          key: 'topic-1',
          title: 'A morning at the market',
          prompt: 'Describe a morning at a busy market.',
          whyL1: '用日常叙事练过去时。',
          targetWords: 100,
          unit: 'word'
        }
      }).success
    ).toBe(false)
  })

  it('clamps the draft to the same target range as the document', () => {
    expect(DocumentCreateDraftSchema.safeParse({ kind: 'free', targetWords: 19 }).success).toBe(
      false
    )
    expect(DocumentCreateDraftSchema.safeParse({ kind: 'free', targetWords: 2001 }).success).toBe(
      false
    )
  })

  it('clamps a typed custom target into 20-2000 at whole units', () => {
    expect(clampDocumentTarget(19)).toBe(20)
    expect(clampDocumentTarget(2001)).toBe(2000)
    expect(clampDocumentTarget(100.4)).toBe(100)
    expect(clampDocumentTarget(99.6)).toBe(100)
    expect(clampDocumentTarget(Number.NaN)).toBe(DOCUMENT_TARGET_MIN)
  })
})
