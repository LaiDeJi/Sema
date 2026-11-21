import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import type { Feedback, ProfileSettings } from '@sema/shared'
import { createDocumentStore } from '../documents/document-store'
import { createJournalStore } from '../journal/journal-store'
import { settleFeedbackRun } from '../feedback/settle'
import { seenCountsForVersion } from './seen-counts'

const tempDirs: string[] = []

async function fixture() {
  const dir = await mkdtemp(join(tmpdir(), 'sema-seen-'))
  tempDirs.push(dir)
  const profilesDir = join(dir, 'profiles')
  const profile: ProfileSettings = {
    schemaVersion: 1,
    id: 'p1',
    name: '林',
    l1: 'zh-Hans',
    targetLanguage: 'en',
    uiLanguage: 'zh-Hans',
    level: { framework: 'cefr', level: 'B1' },
    scenarios: []
  }
  await mkdir(join(profilesDir, 'p1'), { recursive: true })
  await writeFile(
    join(profilesDir, 'p1', 'settings.json'),
    `${JSON.stringify(profile, null, 2)}\n`,
    'utf8'
  )

  let versionCounter = 0
  let eventCounter = 0
  const documents = createDocumentStore(profilesDir, {
    newVersionId: () => `v${++versionCounter}`
  })
  const journal = createJournalStore(profilesDir)
  const document = await documents.create('p1', {
    title: 'A Late Latte',
    kind: 'free',
    targetWords: 100
  })
  const settle = (text: string, feedback: Feedback) =>
    settleFeedbackRun(
      {
        profileId: 'p1',
        documentId: document.id,
        documentTitle: document.meta.title,
        documentKind: document.meta.kind,
        text,
        wordCount: 11,
        framework: 'cefr',
        modelId: 'm',
        feedback,
        elapsedMs: 10
      },
      {
        documents,
        journal,
        newEventId: () => `e${++eventCounter}`,
        now: () => '2026-11-21T09:00:00.000Z'
      }
    )

  return { documents, journal, document, settle }
}

const text = 'Last weekend I go to a coffee shop.'
const feedback: Feedback = {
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
  summaryL1: '整体清楚。',
  estimatedLevel: { framework: 'cefr', level: 'B1' }
}

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })))
})

describe('seen counts for a version', () => {
  it('counts the current issue itself, then a repeat with normalized case and punctuation', async () => {
    const f = await fixture()
    const first = await f.settle(text, feedback)
    expect(
      await seenCountsForVersion({
        documents: f.documents,
        journal: f.journal,
        profileId: 'p1',
        documentId: f.document.id,
        documentVersionId: first.documentVersionId
      })
    ).toEqual({ i1: 1 })

    // A later version repeats the same mistake with different case/punctuation
    // and a different issue id; the chip count includes both.
    const second = await f.settle('Last week I GO to a shop.', {
      ...feedback,
      issues: [{ ...feedback.issues[0]!, id: 'i2', quote: 'GO', start: 12, end: 14 }]
    })
    expect(
      await seenCountsForVersion({
        documents: f.documents,
        journal: f.journal,
        profileId: 'p1',
        documentId: f.document.id,
        documentVersionId: second.documentVersionId
      })
    ).toEqual({ i2: 2 })
  })

  it('does not merge a different category', async () => {
    const f = await fixture()
    await f.settle(text, feedback)
    const second = await f.settle(text, {
      ...feedback,
      issues: [{ ...feedback.issues[0]!, id: 'i2', category: '介词' }]
    })
    expect(
      (
        await seenCountsForVersion({
          documents: f.documents,
          journal: f.journal,
          profileId: 'p1',
          documentId: f.document.id,
          documentVersionId: second.documentVersionId
        })
      ).i2
    ).toBe(1)
  })

  it('returns an empty map for an unknown version instead of failing the report', async () => {
    const f = await fixture()
    await f.settle(text, feedback)
    expect(
      await seenCountsForVersion({
        documents: f.documents,
        journal: f.journal,
        profileId: 'p1',
        documentId: f.document.id,
        documentVersionId: 'missing'
      })
    ).toEqual({})
  })
})
