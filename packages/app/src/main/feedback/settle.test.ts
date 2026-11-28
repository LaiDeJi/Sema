import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  journalCount,
  journalRows,
  journalStats,
  resolveJournalSource,
  type Feedback,
  type ProfileSettings
} from '@sema/shared'
import { buildDrillSet } from '../drills/set-builder'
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

  it('revises a changed correction in place for report, journal, and drills', async () => {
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
    const correctedFix = 'went over'
    const correctedExplanation = '这里强调“去”这个动作。'
    const second = await f.settle({
      ...snapshot,
      feedback: {
        ...feedback,
        issues: [
          {
            ...feedback.issues[0]!,
            id: 'i-fresh',
            suggestedFix: correctedFix,
            explanationL1: correctedExplanation
          }
        ]
      },
      elapsedMs: 2000
    })

    expect(second).toMatchObject({ replaced: true, issueCount: 1, filedIssueCount: 0 })
    const stored = await f.documents.get('p1', f.document.id)
    const reportIssue = stored.versions[0]?.issues[0]
    // Identity is unchanged, so the id and the journal address stay stable.
    expect(reportIssue).toMatchObject({ id: 'i1', suggestedFix: correctedFix })

    const { events } = await f.journal.read('p1')
    expect(events.filter((event) => event.kind === 'issue')).toHaveLength(1)
    const revision = events.find((event) => event.kind === 'issue_revision')
    expect(revision).toMatchObject({
      targetEventId: 'e1',
      issue: { id: 'i1', suggestedFix: correctedFix }
    })

    const rows = journalRows(events)
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({
      eventId: 'e1',
      issueId: 'i1',
      suggestedFix: correctedFix,
      explanationL1: correctedExplanation
    })
    expect(journalCount(events)).toMatchObject({ issues: 1, reviews: 2 })
    expect(journalStats(events, 'all', new Date('2026-11-21T12:00:00.000Z')).rangeTotal).toBe(1)

    const source = resolveJournalSource(stored, 'v1', 'i1')
    expect(source.available && source.issue.suggestedFix).toBe(correctedFix)

    const drill = buildDrillSet({
      events,
      scope: { mode: 'all' },
      length: 6,
      now: new Date('2026-11-21T12:00:00.000Z'),
      attemptedSentences: new Set()
    })
    expect(drill.candidates).toHaveLength(1)
    expect(drill.candidates[0]).toMatchObject({
      sourceEventId: 'e1',
      suggestedFix: correctedFix,
      explanationL1: correctedExplanation
    })
  })

  it('files a new id and retracts a removed one on a replacement report', async () => {
    const f = await fixture()
    const twoIssueFeedback: Feedback = {
      ...feedback,
      issues: [
        feedback.issues[0]!,
        {
          id: 'i2',
          quote: 'stayed',
          start: 43,
          end: 49,
          category: '用词',
          suggestedFix: 'remained',
          explanationL1: '更正式。'
        }
      ]
    }
    const base: SettleSnapshot = {
      profileId: 'p1',
      documentId: f.document.id,
      documentTitle: f.document.meta.title,
      documentKind: f.document.meta.kind,
      text,
      wordCount: 11,
      framework: 'cefr',
      modelId: 'model-a',
      feedback: twoIssueFeedback,
      elapsedMs: 1000
    }
    await f.settle(base)
    const next = await f.settle({
      ...base,
      feedback: {
        ...twoIssueFeedback,
        issues: [
          {
            id: 'i3',
            quote: 'coffee',
            start: 23,
            end: 29,
            category: '用词',
            suggestedFix: 'café',
            explanationL1: '更具体。'
          }
        ]
      },
      elapsedMs: 2000
    })

    expect(next.filedIssueCount).toBe(1)
    const { events } = await f.journal.read('p1')
    expect(events.filter((event) => event.kind === 'issue').map((event) => event.issue.id)).toEqual(
      ['i1', 'i2', 'i3']
    )
    expect(events.filter((event) => event.kind === 'issue_retraction')).toHaveLength(2)

    const rows = journalRows(events)
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ eventId: 'e4', issueId: 'i3', suggestedFix: 'café' })
    expect(journalCount(events)).toMatchObject({ issues: 1, reviews: 2 })

    const drill = buildDrillSet({
      events,
      scope: { mode: 'all' },
      length: 6,
      now: new Date('2026-11-21T12:00:00.000Z'),
      attemptedSentences: new Set()
    })
    expect(drill.candidates.map((candidate) => candidate.sourceEventId)).toEqual(['e4'])
  })

  it('rejects placeholder prose before writing any document version', async () => {
    const f = await fixture()
    await expect(
      f.settle({
        profileId: 'p1',
        documentId: f.document.id,
        documentTitle: f.document.meta.title,
        documentKind: f.document.meta.kind,
        text,
        wordCount: 11,
        framework: 'cefr',
        modelId: 'm',
        feedback: {
          ...feedback,
          summaryL1: 'test',
          issues: [{ ...feedback.issues[0]!, explanationL1: '请确认字段名' }]
        },
        elapsedMs: 10
      })
    ).rejects.toThrow('invalid-feedback-content:summaryL1,issues.0.explanationL1')

    const stored = await f.documents.get('p1', f.document.id)
    expect(stored.versions).toEqual([])
    expect((await f.journal.read('p1')).events).toEqual([])
  })

  it('restores the previous document when the journal append fails', async () => {
    const f = await fixture()
    const before = await f.documents.get('p1', f.document.id)
    const failingJournal: SettleDeps['journal'] = {
      append: () => Promise.reject(new Error('ENOSPC')),
      read: () => Promise.resolve({ events: [], warnings: [] })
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
