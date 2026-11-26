import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  buildIssueJournalEvent,
  buildLevelJournalEvent,
  type Feedback,
  type Issue,
  type JournalEvent,
  type ProfileSettings
} from '@sema/shared'
import { createDocumentStore } from '../documents/document-store'
import { createJournalStore } from './journal-store'
import { createJournalReader } from './journal-reader'

const tempDirs: string[] = []

const now = new Date(2026, 10, 21, 12)

function localIso(year: number, monthIndex: number, day: number, hour = 12): string {
  return new Date(year, monthIndex, day, hour).toISOString()
}

async function fixture(
  options: {
    extraLevels?: { id: string; at: string; level: string; framework: 'cefr' | 'jlpt' }[]
    profile?: Partial<ProfileSettings>
  } = {}
) {
  const dir = await mkdtemp(join(tmpdir(), 'sema-journal-reader-'))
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
    scenarios: [],
    ...options.profile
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
    newVersionId: () => `v${++versionCounter}`,
    now: () => localIso(2026, 10, 20, 9)
  })
  const journal = createJournalStore(profilesDir)
  const document = await documents.create('p1', {
    title: 'A Late Latte',
    kind: 'free',
    targetWords: 50
  })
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
  await documents.applyReview('p1', document.id, {
    text,
    issues: feedback.issues,
    summaryL1: feedback.summaryL1,
    estimatedLevel: feedback.estimatedLevel,
    wordCount: 7,
    model: 'm',
    elapsedMs: 10
  })

  const events: JournalEvent[] = [
    buildIssueJournalEvent({
      id: 'e1',
      profileId: 'p1',
      documentId: document.id,
      documentVersionId: 'v1',
      documentTitle: document.meta.title,
      documentKind: document.meta.kind,
      filedAt: localIso(2026, 10, 18),
      text,
      issue: feedback.issues[0]!
    }),
    buildIssueJournalEvent({
      id: 'e2',
      profileId: 'p1',
      documentId: document.id,
      documentVersionId: 'v1',
      documentTitle: document.meta.title,
      documentKind: document.meta.kind,
      filedAt: localIso(2026, 9, 2),
      text,
      issue: { ...feedback.issues[0]!, id: 'i2', category: '用词' }
    }),
    buildLevelJournalEvent({
      id: 'l1',
      profileId: 'p1',
      documentId: document.id,
      documentVersionId: 'v1',
      filedAt: localIso(2026, 10, 18),
      framework: 'cefr',
      level: 'B1'
    }),
    {
      v: 1,
      id: 'x1',
      kind: 'exclusion',
      profileId: 'p1',
      documentId: document.id,
      filedAt: localIso(2026, 9, 2),
      source: 'feedback',
      targetEventId: 'e2',
      action: 'exclude',
      outcome: 'agreed',
      at: localIso(2026, 9, 2)
    },
    ...(options.extraLevels ?? []).map((entry) =>
      buildLevelJournalEvent({
        id: entry.id,
        profileId: 'p1',
        documentId: document.id,
        documentVersionId: 'v1',
        filedAt: entry.at,
        framework: entry.framework,
        level: entry.level
      })
    )
  ]
  await journal.append('p1', events)

  return {
    documents,
    journal,
    document,
    profile,
    profilesDir,
    nextEventId: () => `e${++eventCounter}`,
    reader: createJournalReader({
      journal,
      documents,
      profiles: {
        list: () => Promise.resolve({ activeId: 'p1', profiles: [profile], warnings: [] })
      },
      now: () => now,
      practiceCounts: () => Promise.resolve({ e1: 2 })
    })
  }
}

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })))
})

describe('journal reader', () => {
  it('lists range rows with header totals, filters, and the practice slot', async () => {
    const f = await fixture()
    const all = await f.reader.list({
      profileId: 'p1',
      range: '8w',
      category: null,
      query: null
    })

    expect(all.totals).toEqual({ issues: 1, excluded: 1, reviews: 1 })
    expect(all.rangeTotal).toBe(1)
    expect(all.rangeExcluded).toBe(1)
    // Excluded records stay visible; only stats and the badge drop them.
    expect(all.rows).toHaveLength(2)
    expect(all.rows[0]).toMatchObject({
      eventId: 'e1',
      category: '时态',
      practiceCount: 2,
      excluded: false,
      documentVersionLabel: 'v1'
    })
    expect(all.rows[1]).toMatchObject({
      eventId: 'e2',
      excluded: true,
      exclusion: { outcome: 'agreed' }
    })

    expect(
      (
        await f.reader.list({
          profileId: 'p1',
          range: '6m',
          category: '用词'
        })
      ).rows.map((row) => row.eventId)
    ).toEqual(['e2'])

    expect(
      (
        await f.reader.list({
          profileId: 'p1',
          range: '6m',
          query: 'coffee'
        })
      ).filteredCount
    ).toBe(0)
    expect(
      (
        await f.reader.list({
          profileId: 'p1',
          range: '6m',
          query: 'A LATE LATTE'
        })
      ).filteredCount
    ).toBe(2)
  })

  it('returns stats for the range and count for the badge', async () => {
    const f = await fixture()
    const stats = await f.reader.stats({ profileId: 'p1', range: '8w' })
    expect(stats.range).toBe('8w')
    expect(stats.buckets).toHaveLength(8)
    expect(stats.categories).toEqual([
      { category: '时态', count: 1, bucketCounts: [0, 0, 0, 0, 0, 0, 0, 1] }
    ])
    expect(await f.reader.count({ profileId: 'p1' })).toEqual({
      issues: 1,
      excluded: 1,
      reviews: 1
    })
    expect(await f.reader.topCategories({ profileId: 'p1' })).toEqual({
      categories: [{ category: '时态', count: 1 }]
    })
  })

  it('reads level impressions against the profile current framework and level', async () => {
    const f = await fixture({
      extraLevels: [
        { id: 'b1', at: localIso(2026, 9, 20), level: 'B2', framework: 'cefr' },
        { id: 'b2', at: localIso(2026, 9, 25), level: 'B2', framework: 'cefr' },
        { id: 'b3', at: localIso(2026, 9, 30), level: 'B2', framework: 'cefr' },
        { id: 'b4', at: localIso(2026, 10, 4), level: 'B2', framework: 'cefr' },
        { id: 'b5', at: localIso(2026, 10, 9), level: 'B2', framework: 'cefr' },
        { id: 'b6', at: localIso(2026, 10, 14), level: 'B2', framework: 'cefr' },
        { id: 'j1', at: localIso(2026, 9, 12), level: 'N2', framework: 'jlpt' }
      ]
    })

    const read = await f.reader.levelImpressions({ profileId: 'p1' })

    expect(read.framework).toBe('cefr')
    expect(read.currentLevel).toEqual({ framework: 'cefr', level: 'B1' })
    expect(read.impressions).toHaveLength(6)
    expect(read.impressions.every((entry) => entry.framework === 'cefr')).toBe(true)
    expect(read.remaining).toBe(0)
    expect(read.suggestion).toEqual({
      framework: 'cefr',
      evidenceLevel: 'B2',
      suggestedLevel: 'B2',
      count: 5,
      spanDays: 24
    })
    expect(read.dismissal).toBeNull()
    expect(read.dismissed).toBe(false)

    // The read is evidence only: a visible suggestion never applies itself.
    const stored = JSON.parse(
      await readFile(join(f.profilesDir, 'p1', 'settings.json'), 'utf8')
    ) as ProfileSettings
    expect(stored.level).toEqual({ framework: 'cefr', level: 'B1' })
  })

  it('reports 再积累 N 次 under six impressions and a stored dismissal', async () => {
    const f = await fixture({
      profile: {
        levelSuggestionDismissal: {
          at: localIso(2026, 10, 20),
          framework: 'cefr',
          level: 'B2'
        }
      },
      extraLevels: [
        { id: 'b1', at: localIso(2026, 10, 1), level: 'B2', framework: 'cefr' },
        { id: 'b2', at: localIso(2026, 10, 5), level: 'B2', framework: 'cefr' }
      ]
    })

    const read = await f.reader.levelImpressions({ profileId: 'p1' })

    expect(read.impressions).toHaveLength(3)
    expect(read.remaining).toBe(3)
    expect(read.suggestion).toBeNull()
    expect(read.dismissal).toMatchObject({ framework: 'cefr', level: 'B2' })
  })

  it('rejects an unknown profile instead of guessing a level', async () => {
    const f = await fixture()
    await expect(f.reader.levelImpressions({ profileId: 'gone' })).rejects.toThrow(
      'profile-not-found'
    )
  })

  it('resolves the exact version and issue, or reports it unavailable', async () => {
    const f = await fixture()
    expect(
      await f.reader.resolveSource({
        profileId: 'p1',
        documentId: f.document.id,
        documentVersionId: 'v1',
        issueId: 'i1'
      })
    ).toMatchObject({ available: true, version: { id: 'v1' }, issue: { id: 'i1' } })

    expect(
      await f.reader.resolveSource({
        profileId: 'p1',
        documentId: f.document.id,
        documentVersionId: 'v9',
        issueId: 'i1'
      })
    ).toEqual({ available: false, reason: 'version-missing' })

    expect(
      await f.reader.resolveSource({
        profileId: 'p1',
        documentId: 'missing',
        documentVersionId: 'v1',
        issueId: 'i1'
      })
    ).toEqual({ available: false, reason: 'document-missing' })
  })

  it('opens every filed issue after an unchanged re-review replaces the report', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'sema-journal-reader-'))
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

    const documents = createDocumentStore(profilesDir, {
      newVersionId: () => 'v1',
      now: () => localIso(2026, 10, 20, 9)
    })
    const journal = createJournalStore(profilesDir)
    const document = await documents.create('p1', {
      title: 'A Late Latte',
      kind: 'free',
      targetWords: 50
    })
    const text = 'Last weekend I go to a coffee shop. Later I buy a latte.'
    const issueAt = (id: string, quote: string, category: string): Issue => {
      const start = text.indexOf(quote)
      return {
        id,
        quote,
        start,
        end: start + quote.length,
        category,
        suggestedFix: quote,
        explanationL1: '这条记录使用最初的批改快照。'
      }
    }
    const firstIssues = [issueAt('i-go', 'go', '时态'), issueAt('i-buy', 'buy', '时态')]

    const first = await documents.applyReview('p1', document.id, {
      text,
      issues: firstIssues,
      summaryL1: '整体清楚。',
      estimatedLevel: { framework: 'cefr', level: 'B1' },
      wordCount: 10,
      model: 'm',
      elapsedMs: 10
    })
    const filed = firstIssues.map((issue, index) =>
      buildIssueJournalEvent({
        id: `e${index + 1}`,
        profileId: 'p1',
        documentId: document.id,
        documentVersionId: first.version.id,
        documentTitle: document.meta.title,
        documentKind: document.meta.kind,
        filedAt: localIso(2026, 10, 18),
        text,
        issue
      })
    )
    await journal.append('p1', filed)

    // The same text is reviewed again. The first issue still matches its quote,
    // span, and category, so it keeps its id; the second issue is gone from the
    // replaced report, leaving only its immutable event snapshot addressable.
    const second = await documents.applyReview('p1', document.id, {
      text,
      issues: [issueAt('retry-go', 'go', '时态'), issueAt('i-latte', 'a latte', '冠词')],
      summaryL1: '整体清楚。',
      estimatedLevel: { framework: 'cefr', level: 'B1' },
      wordCount: 10,
      model: 'm',
      elapsedMs: 10
    })
    expect(second.replaced).toBe(true)
    expect(second.version.id).toBe(first.version.id)
    expect(second.version.issues.map((issue) => issue.id)).toEqual(['i-go', 'i-latte'])

    const reader = createJournalReader({
      journal,
      documents,
      profiles: {
        list: () => Promise.resolve({ activeId: 'p1', profiles: [profile], warnings: [] })
      },
      now: () => now
    })

    for (const event of filed) {
      const resolved = await reader.resolveSource({
        profileId: 'p1',
        documentId: document.id,
        documentVersionId: event.documentVersionId,
        issueId: event.issue.id
      })
      if (!resolved.available) throw new Error(`expected ${event.issue.id}: ${resolved.reason}`)
      expect(resolved.version.id).toBe(first.version.id)
      expect(resolved.version.text).toBe(text)
      expect(resolved.issue).toEqual(event.issue)
      expect(resolved.version.issues.some((issue) => issue.id === event.issue.id)).toBe(true)
    }

    // The dropped issue opens the issue set the journal actually filed for
    // that version, not the newer report's cards.
    const dropped = await reader.resolveSource({
      profileId: 'p1',
      documentId: document.id,
      documentVersionId: first.version.id,
      issueId: 'i-buy'
    })
    if (!dropped.available) throw new Error(dropped.reason)
    expect(dropped.version.issues.map((issue) => issue.id)).toEqual(['i-go', 'i-buy'])

    // Exact matching only: an issue id that was never filed stays unavailable.
    expect(
      await reader.resolveSource({
        profileId: 'p1',
        documentId: document.id,
        documentVersionId: first.version.id,
        issueId: 'never-filed'
      })
    ).toEqual({ available: false, reason: 'issue-missing' })
    expect(
      await reader.resolveSource({
        profileId: 'p1',
        documentId: document.id,
        documentVersionId: 'v9',
        issueId: 'i-buy'
      })
    ).toEqual({ available: false, reason: 'version-missing' })
    expect(
      await reader.resolveSource({
        profileId: 'p1',
        documentId: 'gone',
        documentVersionId: first.version.id,
        issueId: 'i-buy'
      })
    ).toEqual({ available: false, reason: 'document-missing' })
  })
})
