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
import {
  settleFeedbackRun,
  settleImprovementRun,
  type SettleDeps,
  type SettleSnapshot
} from './settle'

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
  it('settles a full review even when the caller supplies an empty resolved list', async () => {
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
      reviewKind: 'full',
      resolvedIssues: [],
      elapsedMs: 4200
    })

    expect(result.documentVersionId).toBe('v1')
    const stored = await f.documents.get('p1', f.document.id)
    expect(stored.versions[0]?.resolvedIssues).toBeUndefined()
    expect(stored.versions[0]?.reviewKind).toBeUndefined()
  })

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

describe('correctness revision settle', () => {
  it('stores resolved prior issues and a new open error without retracting history', async () => {
    const f = await fixture()
    await f.settle({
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
    })

    const revisedText = 'Last weekend I went to a coffee shop and see a friend.'
    const newIssue = {
      id: 'i2',
      quote: 'see',
      start: 41,
      end: 44,
      category: '时态',
      suggestedFix: 'saw',
      explanationL1: '这里的动作也发生在过去。'
    }
    const result = await f.settle({
      profileId: 'p1',
      documentId: f.document.id,
      documentTitle: f.document.meta.title,
      documentKind: f.document.meta.kind,
      text: revisedText,
      wordCount: 10,
      framework: 'cefr',
      modelId: 'model-b',
      feedback: {
        issues: [newIssue],
        summaryL1: '上次的问题已改，但还有一处新的时态错误。',
        estimatedLevel: { framework: 'cefr', level: 'B1' }
      },
      reviewKind: 'revision',
      revisionOf: 'v1',
      resolvedIssues: [feedback.issues[0]!],
      elapsedMs: 1400
    })

    expect(result).toMatchObject({
      documentVersionId: 'v2',
      issueCount: 1,
      filedIssueCount: 1,
      replaced: false
    })
    const stored = await f.documents.get('p1', f.document.id)
    expect(stored.versions[1]).toMatchObject({
      reviewKind: 'revision',
      revisionOf: 'v1',
      resolvedIssues: [{ id: 'i1', quote: 'go' }],
      issues: [{ id: 'i2', quote: 'see' }]
    })
  })
})

describe('improvement settle', () => {
  it('appends one immutable improvement version and no journal event', async () => {
    const f = await fixture()
    const improvement = {
      improvedText: 'Last weekend I went to a coffee shop.',
      notesL1: ['过去时保持一致。', '句子结构清楚。', '补一个具体地点会更生动。']
    }
    const result = await settleImprovementRun(
      {
        profileId: 'p1',
        documentId: f.document.id,
        text: 'Last weekend I go to a coffee shop.',
        wordCount: 8,
        unit: 'word',
        goalLevel: { framework: 'cefr', level: 'B1' },
        modelId: 'model-a',
        improvement,
        elapsedMs: 900
      },
      { documents: f.documents }
    )

    expect(result).toMatchObject({
      documentVersionId: 'v1',
      issueCount: null,
      filedIssueCount: 0,
      replaced: false
    })
    const stored = await f.documents.get('p1', f.document.id)
    expect(stored.versions[0]).toMatchObject({
      mode: 'improvement',
      text: 'Last weekend I go to a coffee shop.',
      improvement: {
        text: improvement.improvedText,
        notesL1: improvement.notesL1,
        goalLevel: { framework: 'cefr', level: 'B1' }
      }
    })
    expect(stored.versions[0]?.issues).toEqual([])
    expect(stored.versions[0]?.improvement).not.toHaveProperty('reason')
    expect((await f.journal.read('p1')).events).toEqual([])
    expect(journalCount((await f.journal.read('p1')).events)).toMatchObject({
      issues: 0,
      reviews: 0
    })
  })

  it('stores teaching notes in essay order even when the model returns them out of order', async () => {
    const f = await fixture()
    const improvedText =
      'First improved sentence fixes the issue clearly. Second improved sentence fixes another point clearly.'
    const firstNote = '第一条：把「First improved sentence fixes the issue clearly.」改得更清楚。'
    const secondNote =
      '第二条：把「Second improved sentence fixes another point clearly.」改得更简洁。'
    await settleImprovementRun(
      {
        profileId: 'p1',
        documentId: f.document.id,
        text: 'First draft sentence has an issue. Second draft sentence has another.',
        wordCount: 11,
        unit: 'word',
        goalLevel: { framework: 'cefr', level: 'B1' },
        modelId: 'model-a',
        improvement: {
          improvedText,
          notesL1: [secondNote, firstNote]
        },
        elapsedMs: 900
      },
      { documents: f.documents }
    )

    const stored = await f.documents.get('p1', f.document.id)
    expect(stored.versions[0]?.improvement?.notesL1).toEqual([firstNote, secondNote])
  })

  it('passes notesWithheld through to the immutable improvement version', async () => {
    const f = await fixture()
    const improvement = {
      improvedText: 'Last weekend I went to a coffee shop.',
      notesL1: ['过去时保持一致。', '句子结构清楚。']
    }
    await settleImprovementRun(
      {
        profileId: 'p1',
        documentId: f.document.id,
        text: 'Last weekend I go to a coffee shop.',
        wordCount: 8,
        unit: 'word',
        goalLevel: { framework: 'cefr', level: 'B1' },
        modelId: 'model-a',
        improvement,
        notesWithheld: 2,
        elapsedMs: 900
      },
      { documents: f.documents }
    )

    const stored = await f.documents.get('p1', f.document.id)
    expect(stored.versions[0]?.improvement).toEqual({
      text: improvement.improvedText,
      notesL1: improvement.notesL1,
      goalLevel: { framework: 'cefr', level: 'B1' },
      notesWithheld: 2
    })
  })

  it('stores the re-run reason on the improvement payload', async () => {
    const f = await fixture()
    await settleImprovementRun(
      {
        profileId: 'p1',
        documentId: f.document.id,
        text: 'Last weekend I go to a coffee shop.',
        wordCount: 8,
        unit: 'word',
        goalLevel: { framework: 'cefr', level: 'B1' },
        modelId: 'model-a',
        improvement: {
          improvedText: 'Last weekend I went to a coffee shop.',
          notesL1: ['过去时保持一致。']
        },
        reason: '更正式一些',
        elapsedMs: 900
      },
      { documents: f.documents }
    )

    const stored = await f.documents.get('p1', f.document.id)
    expect(stored.versions[0]?.improvement).toMatchObject({
      reason: '更正式一些'
    })
  })

  it('drops an invented-quote note before writing a version', async () => {
    const f = await fixture()
    await settleImprovementRun(
      {
        profileId: 'p1',
        documentId: f.document.id,
        text: 'Last weekend I go to a coffee shop.',
        wordCount: 8,
        unit: 'word',
        goalLevel: { framework: 'cefr', level: 'B1' },
        modelId: 'model-a',
        improvement: {
          improvedText: 'Last weekend I went to a coffee shop.',
          notesL1: ['把「never appears in either text」改成了更自然的表达。', '过去时保持一致。']
        },
        elapsedMs: 900
      },
      { documents: f.documents }
    )

    const stored = await f.documents.get('p1', f.document.id)
    expect(stored.versions[0]?.improvement).toMatchObject({
      notesL1: ['过去时保持一致。'],
      notesWithheld: 1
    })
  })

  it('rejects an incomplete improvement before writing a version', async () => {
    const f = await fixture()
    const source = Array.from({ length: 280 }, (_, index) => `word${index}`).join(' ')

    await expect(
      settleImprovementRun(
        {
          profileId: 'p1',
          documentId: f.document.id,
          text: source,
          wordCount: 280,
          unit: 'word',
          goalLevel: { framework: 'cefr', level: 'B1' },
          modelId: 'model-a',
          improvement: {
            improvedText: Array.from({ length: 38 }, (_, index) => `short${index}`).join(' '),
            notesL1: ['过去时保持一致。', '句子结构清楚。', '补一个具体地点会更生动。']
          },
          elapsedMs: 900
        },
        { documents: f.documents }
      )
    ).rejects.toThrow('invalid-improvement-content:source-output-collapse')

    const stored = await f.documents.get('p1', f.document.id)
    expect(stored.versions).toEqual([])
  })
})

describe('optional wording stays out of correctness', () => {
  it('lets a grammar fix close the revision while wording improvement lives only in improvement', async () => {
    const f = await fixture()
    await f.settle({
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
    })

    // The grammar fix is a revision check with no clear error. The optional
    // "coffee shop -> café" wording change is deliberately not reported.
    const revised = 'Last weekend I went to a coffee shop.'
    const revision = await f.settle({
      profileId: 'p1',
      documentId: f.document.id,
      documentTitle: f.document.meta.title,
      documentKind: f.document.meta.kind,
      text: revised,
      wordCount: 8,
      framework: 'cefr',
      modelId: 'model-b',
      feedback: {
        issues: [],
        summaryL1: '这次检查没有发现需要修改的错误。',
        estimatedLevel: { framework: 'cefr', level: 'B1' }
      },
      reviewKind: 'revision',
      revisionOf: 'v1',
      resolvedIssues: [feedback.issues[0]!],
      elapsedMs: 1200
    })
    expect(revision).toMatchObject({ issueCount: 0, documentVersionId: 'v2' })

    const beforeImprovement = (await f.journal.read('p1')).events
    const improvement = await settleImprovementRun(
      {
        profileId: 'p1',
        documentId: f.document.id,
        text: revised,
        wordCount: 8,
        unit: 'word',
        goalLevel: { framework: 'cefr', level: 'B1' },
        modelId: 'model-c',
        improvement: {
          improvedText: 'Last weekend I went to a café.',
          notesL1: ['咖啡店可以换成更具体的 café。', '过去时保持一致。', '句子结构清楚。']
        },
        elapsedMs: 1100
      },
      { documents: f.documents }
    )
    expect(improvement.issueCount).toBeNull()

    const stored = await f.documents.get('p1', f.document.id)
    expect(stored.versions[1]).toMatchObject({
      reviewKind: 'revision',
      issues: [],
      resolvedIssues: [{ id: 'i1' }]
    })
    expect(stored.versions[2]?.improvement?.text).toContain('café')
    expect(stored.versions[2]?.issues).toEqual([])

    const afterImprovement = (await f.journal.read('p1')).events
    expect(afterImprovement).toHaveLength(beforeImprovement.length)
    expect(
      afterImprovement.some((event) => event.kind === 'issue' && event.issue.quote === 'café')
    ).toBe(false)
  })
})
