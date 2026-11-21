import { mkdir, mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  buildIssueJournalEvent,
  journalRows,
  type Feedback,
  type JournalEvent,
  type JournalIssueEvent
} from '@sema/shared'
import { createJournalStore } from './journal-store'
import { createJournalDecisions } from './journal-decisions'

const tempDirs: string[] = []

const text = 'Last weekend I go to a coffee shop.'
const issue: Feedback['issues'][number] = {
  id: 'i1',
  quote: 'go',
  start: 15,
  end: 17,
  category: '时态',
  suggestedFix: 'went',
  explanationL1: '上周末的事用过去时。'
}

function issueEvent(id: string, overrides: Partial<JournalIssueEvent> = {}): JournalIssueEvent {
  return {
    ...buildIssueJournalEvent({
      id,
      profileId: 'p1',
      documentId: 'd1',
      documentVersionId: 'v1',
      documentTitle: 'A Late Latte',
      documentKind: 'free',
      filedAt: '2026-11-21T08:00:00.000Z',
      text,
      issue
    }),
    ...overrides
  }
}

async function fixture() {
  const dir = await mkdtemp(join(tmpdir(), 'sema-journal-decisions-'))
  tempDirs.push(dir)
  const profilesDir = join(dir, 'profiles')
  await mkdir(join(profilesDir, 'p1', 'journal'), { recursive: true })
  await mkdir(join(profilesDir, 'p2', 'journal'), { recursive: true })
  const store = createJournalStore(profilesDir)
  await store.append('p1', [issueEvent('e1'), issueEvent('e2')])
  let counter = 0
  let clock = 0
  const decisions = createJournalDecisions({
    journal: store,
    newEventId: () => `x${++counter}`,
    now: () => new Date(Date.UTC(2026, 10, 21, 9, 0, clock++)).toISOString()
  })
  return { dir, profilesDir, store, decisions }
}

async function eventsAt(profilesDir: string, profileId = 'p1'): Promise<JournalEvent[]> {
  return (await createJournalStore(profilesDir).read(profileId)).events
}

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })))
})

describe('journal decisions', () => {
  it('appends an exclusion with the recorded outcome and never rewrites the issue', async () => {
    const f = await fixture()
    const result = await f.decisions.exclude({
      profileId: 'p1',
      eventId: 'e1',
      outcome: 'disagreed',
      reasonL1: '  这里用过去时也对。  '
    })

    expect(result).toEqual({
      eventId: 'e1',
      excluded: true,
      totals: { issues: 1, excluded: 1, reviews: 0 }
    })

    const events = await eventsAt(f.profilesDir)
    expect(events).toHaveLength(3)
    expect(events[0]).toMatchObject({ id: 'e1', kind: 'issue' })
    expect(events[2]).toMatchObject({
      id: 'x1',
      kind: 'exclusion',
      profileId: 'p1',
      documentId: 'd1',
      targetEventId: 'e1',
      action: 'exclude',
      outcome: 'disagreed',
      reasonL1: '这里用过去时也对。'
    })

    const row = journalRows(events).find((entry) => entry.eventId === 'e1')
    expect(row).toMatchObject({
      excluded: true,
      exclusion: { outcome: 'disagreed', reasonL1: '这里用过去时也对。' }
    })
  })

  it('undoes by appending an undo, and replay restores the same visible rows', async () => {
    const f = await fixture()
    await f.decisions.exclude({ profileId: 'p1', eventId: 'e1', outcome: 'agreed' })
    const undone = await f.decisions.unexclude({ profileId: 'p1', eventId: 'e1' })

    expect(undone).toEqual({
      eventId: 'e1',
      excluded: false,
      totals: { issues: 2, excluded: 0, reviews: 0 }
    })

    const events = await eventsAt(f.profilesDir)
    expect(events.at(-1)).toMatchObject({
      id: 'x2',
      kind: 'exclusion',
      targetEventId: 'e1',
      action: 'undo'
    })
    expect(events.at(-1)).not.toHaveProperty('outcome')
    // The original issue and the exclusion both still exist; nothing is deleted.
    expect(events.filter((event) => event.kind === 'issue')).toHaveLength(2)
    expect(journalRows(events).find((row) => row.eventId === 'e1')).toMatchObject({
      excluded: false,
      exclusion: null
    })
  })

  it('lets the last decision win across exclude, undo, and exclude again', async () => {
    const f = await fixture()
    await f.decisions.exclude({ profileId: 'p1', eventId: 'e1', outcome: 'agreed' })
    await f.decisions.unexclude({ profileId: 'p1', eventId: 'e1' })
    await f.decisions.exclude({
      profileId: 'p1',
      eventId: 'e1',
      outcome: 'unavailable'
    })

    const events = await eventsAt(f.profilesDir)
    expect(events).toHaveLength(5)
    expect(journalRows(events).find((row) => row.eventId === 'e1')).toMatchObject({
      excluded: true,
      exclusion: { outcome: 'unavailable', reasonL1: null }
    })

    // A fresh store over the same file is the rebuild/replay seam.
    const replayed = journalRows((await createJournalStore(f.profilesDir).read('p1')).events)
    expect(replayed.find((row) => row.eventId === 'e1')).toMatchObject({
      excluded: true,
      exclusion: { outcome: 'unavailable' }
    })
  })

  it('rejects an unknown event, a level event, and another profile target', async () => {
    const f = await fixture()
    await f.store.append('p1', [
      {
        v: 1,
        id: 'l1',
        kind: 'level',
        profileId: 'p1',
        documentId: 'd1',
        documentVersionId: 'v1',
        filedAt: '2026-11-21T08:00:00.000Z',
        source: 'feedback',
        framework: 'cefr',
        level: 'B1'
      }
    ])
    await f.store.append('p2', [issueEvent('e9', { profileId: 'p2' })])

    await expect(
      f.decisions.exclude({ profileId: 'p1', eventId: 'nope', outcome: 'agreed' })
    ).rejects.toThrow('journal-event-not-found')
    await expect(
      f.decisions.exclude({ profileId: 'p1', eventId: 'l1', outcome: 'agreed' })
    ).rejects.toThrow('journal-event-not-found')
    await expect(
      f.decisions.exclude({ profileId: 'p1', eventId: 'e9', outcome: 'agreed' })
    ).rejects.toThrow('journal-event-not-found')
    await expect(f.decisions.unexclude({ profileId: 'p1', eventId: 'e9' })).rejects.toThrow(
      'journal-event-not-found'
    )

    expect((await eventsAt(f.profilesDir, 'p2')).map((event) => event.id)).toEqual(['e9'])
  })

  it('keeps the file append-only: one line per decision, in order', async () => {
    const f = await fixture()
    await f.decisions.exclude({ profileId: 'p1', eventId: 'e2', outcome: 'agreed' })
    await f.decisions.unexclude({ profileId: 'p1', eventId: 'e2' })

    const file = join(f.profilesDir, 'p1', 'journal', 'events.jsonl')
    const lines = (await readFile(file, 'utf8')).trim().split('\n')
    expect(lines).toHaveLength(4)
    expect(JSON.parse(lines[0]!)).toMatchObject({ id: 'e1', kind: 'issue' })
    expect(JSON.parse(lines[3]!)).toMatchObject({ id: 'x2', kind: 'exclusion', action: 'undo' })
  })
})
