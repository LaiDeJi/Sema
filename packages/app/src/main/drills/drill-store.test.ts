import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { drillCounts, type DrillAttempt, type DrillSession } from '@sema/shared'
import { createDrillStore } from './drill-store'

const tempDirs: string[] = []

async function tempProfiles() {
  const dir = await mkdtemp(join(tmpdir(), 'sema-drills-'))
  tempDirs.push(dir)
  return { dir, profilesDir: join(dir, 'profiles') }
}

function attempt(overrides: Partial<DrillAttempt> = {}): DrillAttempt {
  return {
    sourceEventId: 'e1',
    category: '时态',
    sentence: 'Yesterday I go to a coffee shop.',
    targetStart: 12,
    targetEnd: 14,
    instructionL1: '只改下划线那一处。',
    filedAt: '2026-11-18T04:00:00.000Z',
    documentTitle: 'A Late Latte',
    answer: 'Yesterday I went to a coffee shop.',
    status: 'judged',
    verdict: 'solved',
    noteL1: '改对了。',
    hintUsed: false,
    suggestedFix: 'went',
    explanationL1: '上周末用过去时。',
    answeredAt: '2026-11-18T04:01:00.000Z',
    ...overrides
  }
}

function session(overrides: Partial<DrillSession> = {}): DrillSession {
  const attempts = overrides.attempts ?? [attempt()]
  return {
    schemaVersion: 1,
    id: 's1',
    profileId: 'p1',
    scope: { mode: 'weak-first' },
    chosenLength: 6,
    actualLength: attempts.length,
    endedEarly: false,
    startedAt: '2026-11-18T04:00:00.000Z',
    endedAt: '2026-11-18T04:05:00.000Z',
    sourceEventIds: attempts.map((entry) => entry.sourceEventId),
    counts: drillCounts(attempts),
    attempts,
    ...overrides
  }
}

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })))
})

describe('drill store', () => {
  it('writes one atomic session file per round and reads it back', async () => {
    const { profilesDir } = await tempProfiles()
    const store = createDrillStore(profilesDir)
    await store.save(session())

    const file = join(profilesDir, 'p1', 'drills', 's1.json')
    const raw = JSON.parse(await readFile(file, 'utf8')) as DrillSession
    expect(raw.id).toBe('s1')
    expect(
      (await readdir(join(profilesDir, 'p1', 'drills'))).filter((name) => name.includes('.tmp'))
    ).toEqual([])
    expect(await store.get('p1', 's1')).toEqual(session())
  })

  it('refuses an inconsistent record before writing a file', async () => {
    const { profilesDir } = await tempProfiles()
    const store = createDrillStore(profilesDir)
    const broken = session()
    broken.counts = { ...broken.counts, solved: 4 }
    await expect(store.save(broken)).rejects.toThrow()
    await expect(readFile(join(profilesDir, 'p1', 'drills', 's1.json'), 'utf8')).rejects.toThrow()
  })

  it('lists summaries newest first and skips a corrupt file with a warning', async () => {
    const { profilesDir } = await tempProfiles()
    const store = createDrillStore(profilesDir, { onWarning: () => {} })
    await store.save(
      session({
        id: 'older',
        startedAt: '2026-11-10T04:00:00.000Z',
        endedAt: '2026-11-10T04:05:00.000Z'
      })
    )
    await store.save(
      session({
        id: 'newer',
        startedAt: '2026-11-18T04:00:00.000Z',
        endedAt: '2026-11-18T04:05:00.000Z'
      })
    )
    await writeFile(join(profilesDir, 'p1', 'drills', 'broken.json'), '{nope', 'utf8')

    const summaries = await store.list('p1')
    expect(summaries.map((entry) => entry.id)).toEqual(['newer', 'older'])
    expect(summaries[0]?.counts.recorded).toBe(1)
  })

  it('collects attempted sentences and counts rounds per source event', async () => {
    const { profilesDir } = await tempProfiles()
    const store = createDrillStore(profilesDir)
    const first = 'Yesterday I go to a coffee shop.'
    await store.save(
      session({
        id: 'r1',
        attempts: [
          attempt({ sourceEventId: 'e1', sentence: first }),
          attempt({
            sourceEventId: 'e2',
            sentence: 'The barista ask me a question.',
            status: 'skipped',
            verdict: null,
            noteL1: null,
            answer: 'The barista ask me a question.'
          })
        ],
        actualLength: 2,
        sourceEventIds: ['e1', 'e2'],
        endedEarly: false
      })
    )
    await store.save(
      session({
        id: 'r2',
        startedAt: '2026-11-19T04:00:00.000Z',
        endedAt: '2026-11-19T04:05:00.000Z',
        attempts: [attempt({ sourceEventId: 'e1', sentence: first })],
        actualLength: 1,
        sourceEventIds: ['e1']
      })
    )

    const attempted = await store.attemptedSentences('p1')
    expect(attempted.has(first.toLowerCase())).toBe(true)
    expect(attempted.has('the barista ask me a question.')).toBe(true)
    expect(await store.practiceCounts('p1')).toEqual({ e1: 2, e2: 1 })
  })

  it('counts rounds, not attempts: a prepared exercise never reached still counts once', async () => {
    const { profilesDir } = await tempProfiles()
    const store = createDrillStore(profilesDir)
    // The round prepared two sentences but 结束本轮 kept only the first attempt.
    await store.save(
      session({
        attempts: [attempt({ sourceEventId: 'e1' })],
        actualLength: 2,
        sourceEventIds: ['e1', 'e2'],
        endedEarly: true
      })
    )

    expect(await store.practiceCounts('p1')).toEqual({ e1: 1, e2: 1 })
  })

  it('never touches documents or the journal', async () => {
    const { profilesDir } = await tempProfiles()
    const profileDir = join(profilesDir, 'p1')
    await mkdir(join(profileDir, 'documents'), { recursive: true })
    await mkdir(join(profileDir, 'journal'), { recursive: true })
    const document = '{"id":"doc1"}\n'
    const journal = '{"kind":"issue"}\n'
    await writeFile(join(profileDir, 'documents', 'doc1.json'), document, 'utf8')
    await writeFile(join(profileDir, 'journal', 'events.jsonl'), journal, 'utf8')
    const before = await readdir(profileDir, { recursive: true })

    await createDrillStore(profilesDir).save(session())

    expect(await readFile(join(profileDir, 'documents', 'doc1.json'), 'utf8')).toBe(document)
    expect(await readFile(join(profileDir, 'journal', 'events.jsonl'), 'utf8')).toBe(journal)
    const after = await readdir(profileDir, { recursive: true })
    expect(after.sort()).toEqual([...before, 'drills', join('drills', 's1.json')].sort())
  })
})
