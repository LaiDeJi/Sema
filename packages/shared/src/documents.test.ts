import { describe, expect, it } from 'vitest'
import {
  DOCUMENT_TARGET_MAX,
  DOCUMENT_TARGET_MIN,
  DocumentCreateDraftSchema,
  DocumentSchema,
  clampDocumentTarget,
  countWritingUnits,
  emptyWorkingDocument,
  extractTextFromTipTap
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

  it('rejects a target outside the settled 50-2000 range', () => {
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

  it('clamps the draft to the same target range as the document', () => {
    expect(DocumentCreateDraftSchema.safeParse({ kind: 'free', targetWords: 49 }).success).toBe(
      false
    )
    expect(DocumentCreateDraftSchema.safeParse({ kind: 'free', targetWords: 2001 }).success).toBe(
      false
    )
  })

  it('clamps a typed custom target into 50-2000 at whole units', () => {
    expect(clampDocumentTarget(49)).toBe(50)
    expect(clampDocumentTarget(2001)).toBe(2000)
    expect(clampDocumentTarget(100.4)).toBe(100)
    expect(clampDocumentTarget(99.6)).toBe(100)
    expect(clampDocumentTarget(Number.NaN)).toBe(DOCUMENT_TARGET_MIN)
  })
})
