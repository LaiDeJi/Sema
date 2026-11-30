import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  countWritingUnits,
  extractTextFromTipTap,
  type TipTapDocument,
  type TipTapNode
} from '@sema/shared'
import { migrateWorkingDraftHardBreaks } from './migrate-working-drafts'

const tempDirs: string[] = []

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })))
})

async function profilesRoot(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), 'sema-hard-break-migration-'))
  tempDirs.push(root)
  const profilesDir = join(root, 'profiles')
  await mkdir(join(profilesDir, 'p1', 'documents'), { recursive: true })
  return profilesDir
}

function hardBreakCount(node: TipTapNode): number {
  return (
    (node.type === 'hardBreak' ? 1 : 0) +
    (node.content ?? []).reduce((total, child) => total + hardBreakCount(child), 0)
  )
}

const legacyDocument = {
  schemaVersion: 1 as const,
  id: 'doc-legacy',
  meta: {
    title: 'The Bagging Area',
    kind: 'free' as const,
    targetWords: 300,
    unit: 'word' as const,
    createdAt: '2026-11-21T08:00:00.000Z',
    updatedAt: '2026-11-21T08:05:00.000Z'
  },
  working: {
    type: 'doc' as const,
    content: [
      {
        type: 'paragraph',
        attrs: { textAlign: 'left' },
        content: [
          { type: 'text', text: 'The bagging area was busy', marks: [{ type: 'bold' }] },
          { type: 'hardBreak' },
          { type: 'text', text: 'and I waited.' }
        ]
      },
      {
        type: 'blockquote',
        content: [
          {
            type: 'paragraph',
            content: [
              { type: 'text', text: 'First quoted line' },
              { type: 'hardBreak' },
              { type: 'text', text: 'second quoted line' }
            ]
          }
        ]
      }
    ]
  },
  versions: [
    {
      id: 'v1',
      documentId: 'doc-legacy',
      reviewedAt: '2026-11-21T08:10:00.000Z',
      text: 'The bagging area was busy\nand I waited.',
      issues: [],
      summaryL1: '整体清楚。',
      estimatedLevel: { framework: 'cefr' as const, level: 'B1' },
      wordCount: 7,
      model: 'deepseek-chat',
      elapsedMs: 1200
    },
    {
      id: 'v2',
      documentId: 'doc-legacy',
      reviewedAt: '2026-11-21T08:20:00.000Z',
      mode: 'improvement' as const,
      text: 'The bagging area was busy\nand I waited.',
      issues: [],
      wordCount: 7,
      model: 'deepseek-chat',
      elapsedMs: 1300,
      improvement: {
        text: 'The bagging area was busy, and I waited.',
        notesL1: ['过去时保持一致。', '句子衔接更清楚。', '用词更具体。'],
        goalLevel: { framework: 'cefr' as const, level: 'B1' }
      }
    }
  ]
}

describe('working-draft hard-break migration', () => {
  it('splits stored hard breaks without touching text, metadata or versions', async () => {
    const profilesDir = await profilesRoot()
    const file = join(profilesDir, 'p1', 'documents', 'doc-legacy.json')
    await writeFile(file, `${JSON.stringify(legacyDocument, null, 2)}\n`, 'utf8')

    const beforeText = extractTextFromTipTap(legacyDocument.working)
    const beforeUnits = countWritingUnits(beforeText, 'word')
    const result = await migrateWorkingDraftHardBreaks(profilesDir)

    expect(result).toEqual({ profiles: 1, documents: 1, rewritten: 1, skipped: 0 })
    const migrated = JSON.parse(await readFile(file, 'utf8')) as typeof legacyDocument

    expect(migrated.meta).toEqual(legacyDocument.meta)
    expect(migrated.versions).toEqual(legacyDocument.versions)
    expect(hardBreakCount(migrated.working as TipTapNode)).toBe(0)
    expect(extractTextFromTipTap(migrated.working as TipTapDocument)).toBe(beforeText)
    expect(
      countWritingUnits(extractTextFromTipTap(migrated.working as TipTapDocument), 'word')
    ).toBe(beforeUnits)
    expect(migrated.working).toEqual({
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          attrs: { textAlign: 'left' },
          content: [{ type: 'text', text: 'The bagging area was busy', marks: [{ type: 'bold' }] }]
        },
        {
          type: 'paragraph',
          attrs: { textAlign: 'left' },
          content: [{ type: 'text', text: 'and I waited.' }]
        },
        {
          type: 'blockquote',
          content: [
            {
              type: 'paragraph',
              content: [{ type: 'text', text: 'First quoted line' }]
            },
            {
              type: 'paragraph',
              content: [{ type: 'text', text: 'second quoted line' }]
            }
          ]
        }
      ]
    })
  })

  it('is idempotent and never rewrites an already-normalized file', async () => {
    const profilesDir = await profilesRoot()
    const file = join(profilesDir, 'p1', 'documents', 'doc-legacy.json')
    await writeFile(file, `${JSON.stringify(legacyDocument, null, 2)}\n`, 'utf8')

    await migrateWorkingDraftHardBreaks(profilesDir)
    const once = await readFile(file, 'utf8')
    const second = await migrateWorkingDraftHardBreaks(profilesDir)

    expect(second).toEqual({ profiles: 1, documents: 1, rewritten: 0, skipped: 0 })
    expect(await readFile(file, 'utf8')).toBe(once)
  })

  it('skips an unreadable document and leaves its bytes alone', async () => {
    const profilesDir = await profilesRoot()
    const file = join(profilesDir, 'p1', 'documents', 'broken.json')
    await writeFile(file, '{', 'utf8')
    const warnings: string[] = []

    const result = await migrateWorkingDraftHardBreaks(profilesDir, {
      onWarning: (message) => warnings.push(message)
    })

    expect(result).toEqual({ profiles: 1, documents: 1, rewritten: 0, skipped: 1 })
    expect(await readFile(file, 'utf8')).toBe('{')
    expect(warnings[0]).toContain('broken.json')
  })

  it('does not rewrite a document that has no hard breaks', async () => {
    const profilesDir = await profilesRoot()
    const file = join(profilesDir, 'p1', 'documents', 'doc-legacy.json')
    const current = {
      ...legacyDocument,
      working: {
        type: 'doc',
        content: [
          { type: 'paragraph', content: [{ type: 'text', text: 'one' }] },
          { type: 'paragraph', content: [{ type: 'text', text: 'two' }] }
        ]
      }
    }
    const bytes = `${JSON.stringify(current, null, 2)}\n`
    await writeFile(file, bytes, 'utf8')

    const result = await migrateWorkingDraftHardBreaks(profilesDir)

    expect(result).toEqual({ profiles: 1, documents: 1, rewritten: 0, skipped: 0 })
    expect(await readFile(file, 'utf8')).toBe(bytes)
  })
})
