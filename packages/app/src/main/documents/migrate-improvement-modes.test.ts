import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { DocumentSchema } from '@sema/shared'
import {
  migrateImprovementModes,
  normalizeLegacyImprovementDocument
} from './migrate-improvement-modes'
import { migrateWorkingDraftHardBreaks } from './migrate-working-drafts'

const tempDirs: string[] = []

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })))
})

async function profilesRoot(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), 'sema-improvement-migration-'))
  tempDirs.push(root)
  const profilesDir = join(root, 'profiles')
  await mkdir(join(profilesDir, 'p1', 'documents'), { recursive: true })
  await mkdir(join(profilesDir, 'p1', 'journal'), { recursive: true })
  return profilesDir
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
    updatedAt: '2026-11-21T08:05:00.000Z',
    futureMetaField: { keep: true }
  },
  working: {
    type: 'doc' as const,
    content: [{ type: 'paragraph', content: [{ type: 'text', text: 'The bagging area.' }] }]
  },
  versions: [
    {
      id: 'v1',
      documentId: 'doc-legacy',
      reviewedAt: '2026-11-21T08:10:00.000Z',
      mode: 'refinement' as const,
      text: 'The bagging area was busy and I waited.',
      issues: [],
      wordCount: 9,
      model: 'deepseek-chat',
      elapsedMs: 1200,
      futureVersionField: ['keep'],
      refinement: {
        text: 'The bagging area was busy, and I waited patiently.',
        notesL1: ['过去时保持一致。'],
        goalLevel: { framework: 'cefr' as const, level: 'B1' },
        futurePayloadField: { keep: true }
      }
    },
    {
      id: 'v2',
      documentId: 'doc-legacy',
      reviewedAt: '2026-11-21T08:20:00.000Z',
      text: 'The bagging area was busy.',
      issues: [],
      summaryL1: '整体清楚。',
      estimatedLevel: { framework: 'cefr' as const, level: 'B1' },
      wordCount: 6,
      model: 'deepseek-chat',
      elapsedMs: 1300
    }
  ],
  futureRootField: { keep: true }
}

describe('improvement mode migration', () => {
  it('renames the mode and payload while preserving content and unknown fields', async () => {
    const profilesDir = await profilesRoot()
    const file = join(profilesDir, 'p1', 'documents', 'doc-legacy.json')
    await writeFile(file, `${JSON.stringify(legacyDocument, null, 2)}\n`, 'utf8')

    const result = await migrateImprovementModes(profilesDir)

    expect(result).toEqual({ profiles: 1, documents: 1, rewritten: 1, skipped: 0 })
    const migrated = JSON.parse(await readFile(file, 'utf8')) as typeof legacyDocument & {
      versions: Array<Record<string, unknown>>
    }
    const improvement = migrated.versions[0]!

    expect(improvement.mode).toBe('improvement')
    expect(improvement).not.toHaveProperty('refinement')
    expect(improvement.improvement).toEqual({
      text: 'The bagging area was busy, and I waited patiently.',
      notesL1: ['过去时保持一致。'],
      goalLevel: { framework: 'cefr', level: 'B1' },
      futurePayloadField: { keep: true }
    })
    expect(improvement).toMatchObject({
      id: 'v1',
      documentId: 'doc-legacy',
      reviewedAt: '2026-11-21T08:10:00.000Z',
      text: 'The bagging area was busy and I waited.',
      wordCount: 9,
      model: 'deepseek-chat',
      elapsedMs: 1200,
      futureVersionField: ['keep']
    })
    expect(migrated.versions[1]).toEqual(legacyDocument.versions[1])
    expect(migrated.meta).toEqual(legacyDocument.meta)
    expect(migrated.working).toEqual(legacyDocument.working)
    expect(migrated.futureRootField).toEqual({ keep: true })
    expect(DocumentSchema.safeParse(migrated).success).toBe(true)
  })

  it('is idempotent and never rewrites an already-migrated file', async () => {
    const profilesDir = await profilesRoot()
    const file = join(profilesDir, 'p1', 'documents', 'doc-legacy.json')
    await writeFile(file, `${JSON.stringify(legacyDocument, null, 2)}\n`, 'utf8')

    await migrateImprovementModes(profilesDir)
    const once = await readFile(file, 'utf8')
    const second = await migrateImprovementModes(profilesDir)

    expect(second).toEqual({ profiles: 1, documents: 1, rewritten: 0, skipped: 0 })
    expect(await readFile(file, 'utf8')).toBe(once)
  })

  it('migrates a short legacy model without judging it again', async () => {
    const profilesDir = await profilesRoot()
    const file = join(profilesDir, 'p1', 'documents', 'doc-legacy.json')
    const short = {
      ...legacyDocument,
      versions: [
        {
          ...legacyDocument.versions[0],
          refinement: {
            ...legacyDocument.versions[0]!.refinement,
            text: Array.from({ length: 38 }, () => 'short').join(' '),
            notesL1: []
          }
        }
      ]
    }
    await writeFile(file, `${JSON.stringify(short, null, 2)}\n`, 'utf8')

    const result = await migrateImprovementModes(profilesDir)

    expect(result.rewritten).toBe(1)
    const migrated = JSON.parse(await readFile(file, 'utf8')) as {
      versions: Array<Record<string, unknown>>
    }
    expect(migrated.versions[0]?.mode).toBe('improvement')
    expect(migrated.versions[0]?.improvement).toMatchObject({
      text: Array.from({ length: 38 }, () => 'short').join(' '),
      notesL1: []
    })
    expect(DocumentSchema.safeParse(migrated).success).toBe(true)
  })

  it('skips an unreadable file and leaves its bytes alone', async () => {
    const profilesDir = await profilesRoot()
    const file = join(profilesDir, 'p1', 'documents', 'broken.json')
    await writeFile(file, '{', 'utf8')
    const warnings: string[] = []

    const result = await migrateImprovementModes(profilesDir, {
      onWarning: (message) => warnings.push(message)
    })

    expect(result).toEqual({ profiles: 1, documents: 1, rewritten: 0, skipped: 1 })
    expect(await readFile(file, 'utf8')).toBe('{')
    expect(warnings[0]).toContain('broken.json')
  })

  it('skips a structurally invalid document even without legacy names', async () => {
    const profilesDir = await profilesRoot()
    const file = join(profilesDir, 'p1', 'documents', 'doc-legacy.json')
    const bytes = `${JSON.stringify({ schemaVersion: 1, id: 'doc-legacy', versions: 'nope' })}\n`
    await writeFile(file, bytes, 'utf8')
    const warnings: string[] = []

    const result = await migrateImprovementModes(profilesDir, {
      onWarning: (message) => warnings.push(message)
    })

    expect(result).toEqual({ profiles: 1, documents: 1, rewritten: 0, skipped: 1 })
    expect(await readFile(file, 'utf8')).toBe(bytes)
    expect(warnings[0]).toContain('document-invalid')
  })

  it('skips a conflicting legacy and canonical payload, but reads the canonical one', async () => {
    const profilesDir = await profilesRoot()
    const file = join(profilesDir, 'p1', 'documents', 'doc-legacy.json')
    const conflicting = {
      ...legacyDocument,
      versions: [
        {
          ...legacyDocument.versions[0],
          improvement: {
            ...legacyDocument.versions[0]!.refinement,
            text: 'The canonical improvement wins.'
          }
        }
      ]
    }
    const bytes = `${JSON.stringify(conflicting, null, 2)}\n`
    await writeFile(file, bytes, 'utf8')
    const warnings: string[] = []

    const result = await migrateImprovementModes(profilesDir, {
      onWarning: (message) => warnings.push(message)
    })
    const normalized = normalizeLegacyImprovementDocument(conflicting)

    expect(result).toEqual({ profiles: 1, documents: 1, rewritten: 0, skipped: 1 })
    expect(await readFile(file, 'utf8')).toBe(bytes)
    expect(warnings[0]).toContain('conflicting improvement payload')
    expect(normalized.conflicts).toEqual(['v1'])
    expect(normalized.changed).toBe(true)
    expect((normalized.value as typeof conflicting).versions[0]?.improvement.text).toBe(
      'The canonical improvement wins.'
    )
    expect((normalized.value as typeof conflicting).versions[0]).not.toHaveProperty('refinement')
  })

  it('collapses equal legacy and canonical payloads to the canonical key', async () => {
    const profilesDir = await profilesRoot()
    const file = join(profilesDir, 'p1', 'documents', 'doc-legacy.json')
    const equal = {
      ...legacyDocument,
      versions: [
        {
          ...legacyDocument.versions[0],
          improvement: legacyDocument.versions[0]!.refinement
        }
      ]
    }
    await writeFile(file, `${JSON.stringify(equal, null, 2)}\n`, 'utf8')

    const result = await migrateImprovementModes(profilesDir)

    expect(result).toEqual({ profiles: 1, documents: 1, rewritten: 1, skipped: 0 })
    const migrated = JSON.parse(await readFile(file, 'utf8')) as {
      versions: Array<Record<string, unknown>>
    }
    expect(migrated.versions[0]?.mode).toBe('improvement')
    expect(migrated.versions[0]).not.toHaveProperty('refinement')
    expect(migrated.versions[0]?.improvement).toEqual(legacyDocument.versions[0]!.refinement)
  })

  it('runs before the hard-break pass so both migrations can finish', async () => {
    const profilesDir = await profilesRoot()
    const file = join(profilesDir, 'p1', 'documents', 'doc-legacy.json')
    const withHardBreak = {
      ...legacyDocument,
      working: {
        type: 'doc' as const,
        content: [
          {
            type: 'paragraph',
            content: [
              { type: 'text', text: 'First line' },
              { type: 'hardBreak' },
              { type: 'text', text: 'second line.' }
            ]
          }
        ]
      }
    }
    await writeFile(file, `${JSON.stringify(withHardBreak, null, 2)}\n`, 'utf8')

    expect((await migrateImprovementModes(profilesDir)).rewritten).toBe(1)
    expect((await migrateWorkingDraftHardBreaks(profilesDir)).rewritten).toBe(1)

    const migrated = JSON.parse(await readFile(file, 'utf8')) as {
      versions: Array<Record<string, unknown>>
      working: { content: Array<{ content?: Array<{ type?: string }> }> }
    }
    expect(migrated.versions[0]?.mode).toBe('improvement')
    expect(
      migrated.working.content.some((node) =>
        (node.content ?? []).some((child) => child.type === 'hardBreak')
      )
    ).toBe(false)
  })

  it('never touches journal events or logs', async () => {
    const profilesDir = await profilesRoot()
    const file = join(profilesDir, 'p1', 'documents', 'doc-legacy.json')
    await writeFile(file, `${JSON.stringify(legacyDocument, null, 2)}\n`, 'utf8')
    const journal = join(profilesDir, 'p1', 'journal', 'events.jsonl')
    const journalBytes = `${JSON.stringify({ kind: 'issue', mode: 'refinement' })}\n`
    await writeFile(journal, journalBytes, 'utf8')

    await migrateImprovementModes(profilesDir)

    expect(await readFile(journal, 'utf8')).toBe(journalBytes)
    expect(await readdir(join(profilesDir, 'p1', 'journal'))).toEqual(['events.jsonl'])
  })
})
