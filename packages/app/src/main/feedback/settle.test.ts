import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import type { Feedback, ProfileSettings } from '@sema/shared'
import { createDocumentStore } from '../documents/document-store'
import { createJournalStore } from '../journal/journal-store'
import { settleFeedbackRun, type SettleDeps, type SettleSnapshot } from './settle'

const tempDirs: string[] = []

async function fixture() {
  const dir = await mkdtemp(join(tmpdir(), 'sema-settle-'))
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
  let clock = 0
  const documents = createDocumentStore(profilesDir, {
    newVersionId: () => `v${++versionCounter}`,
    now: () => `2026-11-21T08:0${clock++}:00.000Z`
  })
  const journal = createJournalStore(profilesDir)
  const document = await documents.create('p1', {
    title: 'A Late Latte',
    kind: 'free',
    targetWords: 100
  })

  return {
    documents,
    journal,
    document,
    settle: (snapshot: SettleSnapshot) =>
      settleFeedbackRun(snapshot, {
        documents,
        journal,
        newEventId: () => `e${++eventCounter}`,
        now: () => '2026-11-21T09:00:00.000Z'
      })
  }
}

const text = 'Last weekend I go to a coffee shop. Then I stayed home.'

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

describe('settle a feedback run', () => {
  it('commits the version, one issue event, and exactly one level event', async () => {
    const f = await fixture()
    const result = await f.settle({
      profileId: 'p1',
      documentId: f.document.id,
      documentTitle: f.document.meta.title,
      documentKind: f.document.meta.kind,
      text,
      wordCount: 11,
      framework: 'cefr',
      modelId: 'deepseek-chat',
      feedback,
      elapsedMs: 4200
    })

    expect(result).toEqual({
      documentVersionId: 'v1',
      issueCount: 1,
      filedIssueCount: 1,
      replaced: false
    })

    const stored = await f.documents.get('p1', f.document.id)
    expect(stored.versions).toHaveLength(1)
    expect(stored.versions[0]).toMatchObject({
      id: 'v1',
      documentId: f.document.id,
      text,
      summaryL1: '整体清楚。',
      estimatedLevel: { framework: 'cefr', level: 'B1' },
      wordCount: 11,
      model: 'deepseek-chat',
      elapsedMs: 4200
    })

    const { events } = await f.journal.read('p1')
    expect(events).toHaveLength(2)
    const issueEvent = events.find((event) => event.kind === 'issue')
    const levelEvent = events.find((event) => event.kind === 'level')
    expect(issueEvent).toMatchObject({
      id: 'e1',
      documentVersionId: 'v1',
      documentTitle: 'A Late Latte',
      documentKind: 'free',
      sentence: 'Last weekend I go to a coffee shop.',
      sentenceStart: 0,
      sentenceEnd: 35,
      targetStart: 15,
      targetEnd: 17
    })
    expect(levelEvent).toMatchObject({
      id: 'e2',
      documentVersionId: 'v1',
      framework: 'cefr',
      level: 'B1'
    })
  })

  it('files no issue events for zero issues but still one level event', async () => {
    const f = await fixture()
    const result = await f.settle({
      profileId: 'p1',
      documentId: f.document.id,
      documentTitle: f.document.meta.title,
      documentKind: f.document.meta.kind,
      text,
      wordCount: 11,
      framework: 'cefr',
      modelId: 'm',
      feedback: {
        issues: [],
        summaryL1: '没有发现问题。',
        estimatedLevel: feedback.estimatedLevel
      },
      elapsedMs: 10
    })

    expect(result.issueCount).toBe(0)
    expect(result.filedIssueCount).toBe(0)
    const { events } = await f.journal.read('p1')
    expect(events.map((event) => event.kind)).toEqual(['level'])
  })

  it('replaces an unchanged report and files only the level event', async () => {
    const f = await fixture()
    const snapshot: SettleSnapshot = {
      profileId: 'p1',
      documentId: f.document.id,
      documentTitle: f.document.meta.title,
      documentKind: f.document.meta.kind,
      text,
      wordCount: 11,
      framework: 'cefr',
      modelId: 'model-a',
      feedback,
      elapsedMs: 1000
    }
    await f.settle(snapshot)
    const second = await f.settle({
      ...snapshot,
      modelId: 'model-b',
      feedback: { ...feedback, summaryL1: '第二次小结。' },
      elapsedMs: 2000
    })

    expect(second).toEqual({
      documentVersionId: 'v1',
      issueCount: 1,
      filedIssueCount: 0,
      replaced: true
    })
    const stored = await f.documents.get('p1', f.document.id)
    expect(stored.versions).toHaveLength(1)
    expect(stored.versions[0]?.summaryL1).toBe('第二次小结。')
    expect(stored.versions[0]?.model).toBe('model-b')
    // The re-run reports the same issue under the id the journal already filed.
    expect(stored.versions[0]?.issues[0]?.id).toBe('i1')

    const { events } = await f.journal.read('p1')
    // The first settle filed one issue + one level; the unchanged re-run adds
    // only one level event and no second issue event.
    expect(events.filter((event) => event.kind === 'issue')).toHaveLength(1)
    expect(events.filter((event) => event.kind === 'level')).toHaveLength(2)
    expect(events.at(-1)).toMatchObject({ kind: 'level', documentVersionId: 'v1' })
    const issueEvent = events.find((event) => event.kind === 'issue')
    if (issueEvent?.kind !== 'issue') throw new Error('missing issue event')
    expect(issueEvent.documentVersionId).toBe('v1')
    expect(stored.versions[0]?.issues.some((issue) => issue.id === issueEvent.issue.id)).toBe(true)
  })

  it('restores the previous document when the journal append fails', async () => {
    const f = await fixture()
    const before = await f.documents.get('p1', f.document.id)
    const failingJournal: SettleDeps['journal'] = {
      append: () => Promise.reject(new Error('ENOSPC'))
    }

    await expect(
      settleFeedbackRun(
        {
          profileId: 'p1',
          documentId: f.document.id,
          documentTitle: f.document.meta.title,
          documentKind: f.document.meta.kind,
          text,
          wordCount: 11,
          framework: 'cefr',
          modelId: 'm',
          feedback,
          elapsedMs: 10
        },
        {
          documents: f.documents,
          journal: failingJournal,
          newEventId: () => 'e1',
          now: () => '2026-11-21T09:00:00.000Z'
        }
      )
    ).rejects.toThrow('ENOSPC')

    expect(await f.documents.get('p1', f.document.id)).toEqual(before)
  })

  it('appends a new version and its issues when the text changed', async () => {
    const f = await fixture()
    const snapshot: SettleSnapshot = {
      profileId: 'p1',
      documentId: f.document.id,
      documentTitle: f.document.meta.title,
      documentKind: f.document.meta.kind,
      text,
      wordCount: 11,
      framework: 'cefr',
      modelId: 'm',
      feedback,
      elapsedMs: 1000
    }
    await f.settle(snapshot)
    const second = await f.settle({
      ...snapshot,
      text: `${text} I go again.`,
      feedback: {
        ...feedback,
        issues: [{ ...feedback.issues[0]!, id: 'i2', start: 58, end: 60, quote: 'go' }]
      }
    })

    expect(second).toEqual({
      documentVersionId: 'v2',
      issueCount: 1,
      filedIssueCount: 1,
      replaced: false
    })
    const stored = await f.documents.get('p1', f.document.id)
    expect(stored.versions).toHaveLength(2)
    const { events } = await f.journal.read('p1')
    expect(events.filter((event) => event.kind === 'issue')).toHaveLength(2)
    expect(events.filter((event) => event.kind === 'level')).toHaveLength(2)
  })
})
