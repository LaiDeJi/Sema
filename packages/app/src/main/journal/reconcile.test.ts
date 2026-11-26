import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  buildIssueJournalEvent,
  currentJournalIssueEvents,
  journalCount,
  journalRows,
  journalStats,
  type Document,
  type Issue,
  type JournalEvent,
  type ProfileSettings
} from '@sema/shared'
import { buildDrillSet } from '../drills/set-builder'
import { createDocumentStore } from '../documents/document-store'
import { createJournalReader } from './journal-reader'
import { createJournalStore } from './journal-store'
import { createJournalReconciler } from './reconcile'

const tempDirs: string[] = []
const now = new Date('2026-11-26T12:00:00.000Z')
const oldFiledAt = '2026-11-25T12:34:14.428Z'
const reviewedAt = '2026-11-25T16:36:31.438Z'

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })))
})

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

interface Token {
  quote: string
  start: number
  end: number
  sentenceStart: number
  sentenceEnd: number
}

function tokenText(count: number): { text: string; tokens: Token[] } {
  const sentences = Array.from(
    { length: count },
    (_, index) => `Sentence ${index} has token${index} inside it.`
  )
  const text = sentences.join(' ')
  const tokens: Token[] = []
  let start = 0
  for (let index = 0; index < sentences.length; index += 1) {
    const sentence = sentences[index]!
    const quote = `token${index}`
    const quoteStart = sentence.indexOf(quote)
    tokens.push({
      quote,
      start: start + quoteStart,
      end: start + quoteStart + quote.length,
      sentenceStart: start,
      sentenceEnd: start + sentence.length
    })
    start += sentence.length + 1
  }
  return { text, tokens }
}

function issueAt(token: Token, id: string, category: string, fix: string): Issue {
  return {
    id,
    quote: token.quote,
    start: token.start,
    end: token.end,
    category,
    suggestedFix: fix,
    explanationL1: `解释 ${id}`
  }
}

function oldEvent(document: Document, text: string, issue: Issue): JournalEvent {
  return buildIssueJournalEvent({
    id: `old-${issue.id}`,
    profileId: 'p1',
    documentId: document.id,
    documentVersionId: 'v1',
    documentTitle: document.meta.title,
    documentKind: document.meta.kind,
    filedAt: oldFiledAt,
    text,
    issue
  })
}

async function fixture(input: {
  current: (tokens: Token[]) => Issue[]
  old: (context: { document: Document; text: string; tokens: Token[] }) => JournalEvent[]
}) {
  const dir = await mkdtemp(join(tmpdir(), 'sema-journal-reconcile-'))
  tempDirs.push(dir)
  const profilesDir = join(dir, 'profiles')
  await mkdir(join(profilesDir, 'p1'), { recursive: true })
  await writeFile(
    join(profilesDir, 'p1', 'settings.json'),
    `${JSON.stringify(profile, null, 2)}\n`,
    'utf8'
  )

  const { text, tokens } = tokenText(12)
  const documents = createDocumentStore(profilesDir, {
    newVersionId: () => 'v1',
    now: () => reviewedAt
  })
  const journal = createJournalStore(profilesDir)
  const document = await documents.create('p1', {
    title: 'The Case for Free City Buses',
    kind: 'free',
    targetWords: 100
  })
  const issues = input.current(tokens)
  const review = await documents.applyReview('p1', document.id, {
    text,
    issues,
    summaryL1: '整体清楚。',
    estimatedLevel: { framework: 'cefr', level: 'B1' },
    wordCount: 100,
    model: 'm',
    elapsedMs: 10
  })
  await journal.append('p1', input.old({ document, text, tokens }))

  let eventCounter = 0
  const reconciler = createJournalReconciler({
    journal,
    documents,
    newEventId: () => `new-${++eventCounter}`
  })
  const reader = createJournalReader({
    journal,
    documents,
    profiles: {
      list: () => Promise.resolve({ activeId: 'p1', profiles: [profile], warnings: [] })
    },
    reconcile: (profileId) => reconciler.reconcile(profileId),
    now: () => now
  })

  return {
    document,
    review,
    text,
    tokens,
    issues,
    documents,
    journal,
    reader,
    nextEventIdCalls: () => eventCounter
  }
}

describe('journal reconciliation', () => {
  it('repairs the observed 12-current / 11-old legacy report exactly once', async () => {
    const f = await fixture({
      current: (tokens) =>
        tokens.map((token, index) =>
          issueAt(token, `current-${index}`, index === 7 ? '搭配' : `类别-${index}`, `fix-${index}`)
        ),
      old: ({ document, text, tokens }) => {
        const events: JournalEvent[] = []
        // One surviving id: same quote, span, and category, new correction.
        events.push(oldEvent(document, text, issueAt(tokens[7]!, 'current-7', '搭配', 'old-fix-7')))
        // Ten ids changed along with the quote/span/category, so there is no
        // fallback match: each old filing is retracted and the current issue is
        // filed. The twelfth current issue has no old event at all.
        for (const index of [0, 1, 2, 3, 4, 5, 6, 8, 9, 10]) {
          const token = tokens[index]!
          events.push(
            oldEvent(document, text, {
              id: `old-${index}`,
              quote: 'Sentence',
              start: token.sentenceStart,
              end: token.sentenceStart + 'Sentence'.length,
              category: `旧类别-${index}`,
              suggestedFix: `old-fix-${index}`,
              explanationL1: `旧解释 ${index}`
            })
          )
        }
        return events
      }
    })

    const list = await f.reader.list({ profileId: 'p1', range: 'all', category: null, query: null })
    expect(list.rows).toHaveLength(12)
    expect(list.totals).toMatchObject({ issues: 12 })

    const { events } = await f.journal.read('p1')
    expect(events.filter((event) => event.kind === 'issue')).toHaveLength(22)
    expect(events.filter((event) => event.kind === 'issue_revision')).toHaveLength(1)
    expect(events.filter((event) => event.kind === 'issue_retraction')).toHaveLength(10)
    const retractedIds = events
      .filter((event) => event.kind === 'issue_retraction')
      .map((event) => event.targetEventId)
      .sort()
    expect(retractedIds).toEqual(
      [0, 1, 2, 3, 4, 5, 6, 8, 9, 10].map((index) => `old-old-${index}`).sort()
    )
    expect(events.find((event) => event.kind === 'issue_revision')).toMatchObject({
      targetEventId: 'old-current-7',
      issue: { id: 'current-7', suggestedFix: 'fix-7' }
    })

    const live = currentJournalIssueEvents(events)
    expect(live).toHaveLength(12)
    for (const issue of f.issues) {
      const found = live.find((entry) => entry.issue.id === issue.id)
      expect(found?.issue).toEqual(issue)
    }

    expect(journalCount(events)).toMatchObject({ issues: 12 })
    expect(journalStats(events, 'all', now).rangeTotal).toBe(12)

    const rows = journalRows(events)
    expect(rows).toHaveLength(12)
    for (const issue of f.issues) {
      const row = rows.find((entry) => entry.issueId === issue.id)
      expect(row).toMatchObject({
        issueId: issue.id,
        category: issue.category,
        quote: issue.quote,
        suggestedFix: issue.suggestedFix,
        explanationL1: issue.explanationL1
      })
      if (issue.id === 'current-7') expect(row?.eventId).toBe('old-current-7')
      else expect(row?.eventId).toMatch(/^new-/)
    }

    const drill = buildDrillSet({
      events,
      scope: { mode: 'all' },
      length: 12,
      now,
      attemptedSentences: new Set()
    })
    expect(drill.candidates).toHaveLength(12)
    expect(
      drill.candidates.find((candidate) => candidate.sourceEventId === 'old-current-7')
    ).toMatchObject({ suggestedFix: 'fix-7' })

    // Every historical event is still in the ledger; none was mutated or lost.
    expect(
      events.filter((event) => event.kind === 'issue' && event.id.startsWith('old-'))
    ).toHaveLength(11)
    const missing = events.find(
      (event) =>
        event.kind === 'issue' && event.id.startsWith('new-') && event.issue.id === 'current-11'
    )
    expect(missing).toMatchObject({ filedAt: reviewedAt, documentVersionId: 'v1' })

    const beforeSecondRun = events.length
    const idCalls = f.nextEventIdCalls()
    await f.reader.count({ profileId: 'p1' })
    const second = await f.journal.read('p1')
    expect(second.events).toHaveLength(beforeSecondRun)
    expect(f.nextEventIdCalls()).toBe(idCalls)
  })

  it('matches a changed legacy id by quote, exact span, and category, then revises that filing', async () => {
    const f = await fixture({
      current: (tokens) =>
        tokens.map((token, index) =>
          index === 0
            ? issueAt(token, 'current-0', '时态', 'went')
            : issueAt(token, `current-${index}`, '其他', 'fix')
        ),
      old: ({ document, text, tokens }) => [
        oldEvent(document, text, issueAt(tokens[0]!, 'legacy-0', '时态', 'goed'))
      ]
    })
    // Only the first issue has an old filing; the rest are new occurrences.
    const count = await f.reader.count({ profileId: 'p1' })
    expect(count.issues).toBe(12)

    const { events } = await f.journal.read('p1')
    // The first current issue reused the legacy filing, so only the other 11
    // issues needed a missing event. No retraction: the legacy filing matched.
    expect(events.filter((event) => event.kind === 'issue')).toHaveLength(12)
    expect(events.filter((event) => event.kind === 'issue_retraction')).toHaveLength(0)
    const revision = events.find((event) => event.kind === 'issue_revision')
    expect(revision).toMatchObject({
      targetEventId: 'old-legacy-0',
      issue: { id: 'current-0', suggestedFix: 'went' }
    })

    const row = journalRows(events).find((entry) => entry.issueId === 'current-0')
    expect(row).toMatchObject({
      eventId: 'old-legacy-0',
      suggestedFix: 'went'
    })

    const before = events.length
    await f.reader.count({ profileId: 'p1' })
    expect((await f.journal.read('p1')).events).toHaveLength(before)
  })

  it('retracts every old filing when the stored current report has no issues', async () => {
    const f = await fixture({
      current: () => [],
      old: ({ document, text, tokens }) => [
        oldEvent(document, text, issueAt(tokens[0]!, 'old-0', '时态', 'went'))
      ]
    })

    expect(await f.reader.count({ profileId: 'p1' })).toMatchObject({ issues: 0 })
    const { events } = await f.journal.read('p1')
    expect(events.filter((event) => event.kind === 'issue_retraction')).toHaveLength(1)
    expect(journalRows(events)).toHaveLength(0)

    const before = events.length
    await f.reader.count({ profileId: 'p1' })
    expect((await f.journal.read('p1')).events).toHaveLength(before)
  })

  it('leaves a deleted version’s events alone', async () => {
    const f = await fixture({
      current: (tokens) => [issueAt(tokens[0]!, 'current-0', '时态', 'went')],
      old: ({ document, text, tokens }) => {
        const kept = oldEvent(document, text, issueAt(tokens[0]!, 'current-0', '时态', 'went'))
        return [
          kept,
          buildIssueJournalEvent({
            id: 'gone-1',
            profileId: 'p1',
            documentId: document.id,
            documentVersionId: 'gone-version',
            documentTitle: document.meta.title,
            documentKind: document.meta.kind,
            filedAt: oldFiledAt,
            text,
            issue: issueAt(tokens[1]!, 'gone-issue', '旧类', 'old')
          })
        ]
      }
    })

    await f.reader.count({ profileId: 'p1' })
    const { events } = await f.journal.read('p1')
    expect(events.some((event) => event.kind === 'issue' && event.id === 'gone-1')).toBe(true)
    expect(
      events.some((event) => event.kind === 'issue_retraction' && event.targetEventId === 'gone-1')
    ).toBe(false)
  })
})
