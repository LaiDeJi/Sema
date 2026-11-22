import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  buildIssueJournalEvent,
  buildLevelJournalEvent,
  type Feedback,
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
})
