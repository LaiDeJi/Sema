import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import type { JournalIssueEvent, JournalLevelEvent } from '@sema/shared'
import { createJournalStore } from './journal-store'

const tempDirs: string[] = []

async function storeAtTemp() {
  const dir = await mkdtemp(join(tmpdir(), 'sema-journal-'))
  tempDirs.push(dir)
  const profilesDir = join(dir, 'profiles')
  const warnings: string[] = []
  return {
    dir,
    profilesDir,
    warnings,
    store: createJournalStore(profilesDir, { onWarning: (message) => warnings.push(message) })
  }
}

const issueEvent: JournalIssueEvent = {
  v: 1,
  id: 'e1',
  kind: 'issue',
  profileId: 'p1',
  documentId: 'd1',
  documentVersionId: 'v1',
  documentTitle: 'A Late Latte',
  documentKind: 'free',
  filedAt: '2026-11-21T08:10:00.000Z',
  source: 'feedback',
  sentence: 'Last weekend I go to a coffee shop.',
  sentenceStart: 0,
  sentenceEnd: 35,
  targetStart: 15,
  targetEnd: 17,
  issue: {
    id: 'i1',
    quote: 'go',
    start: 15,
    end: 17,
    category: '时态',
    suggestedFix: 'went',
    explanationL1: '上周末的事用过去时。'
  }
}

const levelEvent: JournalLevelEvent = {
  v: 1,
  id: 'e2',
  kind: 'level',
  profileId: 'p1',
  documentId: 'd1',
  documentVersionId: 'v1',
  filedAt: '2026-11-21T08:10:00.000Z',
  source: 'feedback',
  framework: 'cefr',
  level: 'B1'
}

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })))
})

describe('journal store', () => {
  it('appends events as one JSONL file and reads them back in order', async () => {
    const { store, profilesDir } = await storeAtTemp()

    await store.append('p1', [issueEvent, levelEvent])
    await store.append('p1', [{ ...levelEvent, id: 'e3' }])

    const { events, warnings } = await store.read('p1')
    expect(events.map((event) => event.id)).toEqual(['e1', 'e2', 'e3'])
    expect(events[0]?.kind).toBe('issue')
    expect(warnings).toEqual([])

    const file = join(profilesDir, 'p1', 'journal', 'events.jsonl')
    const lines = (await readFile(file, 'utf8')).trim().split('\n')
    expect(lines).toHaveLength(3)
    expect(JSON.parse(lines[0]!)).toMatchObject({ id: 'e1', kind: 'issue' })
  })

  it('returns an empty list when the profile has never filed an event', async () => {
    const { store } = await storeAtTemp()
    await expect(store.read('p1')).resolves.toEqual({ events: [], warnings: [] })
  })

  it('skips a corrupt line with one warning and keeps the rest', async () => {
    const { store, profilesDir, warnings } = await storeAtTemp()
    await store.append('p1', [issueEvent])
    const file = join(profilesDir, 'p1', 'journal', 'events.jsonl')
    await writeFile(file, `${JSON.stringify(issueEvent)}\n{not json\n{"v":1}\n`, 'utf8')

    const result = await store.read('p1')
    expect(result.events.map((event) => event.id)).toEqual(['e1'])
    expect(warnings).toHaveLength(2)
    expect(warnings[0]).toContain('line 2')
    expect(warnings[1]).toContain('line 3')
  })

  it('rejects an unsafe profile id before touching a path', async () => {
    const { store } = await storeAtTemp()
    await expect(store.append('../p1', [issueEvent])).rejects.toThrow('profile-id-invalid')
    await expect(store.read('../p1')).rejects.toThrow('profile-id-invalid')
  })

  it('creates the journal directory on the first append', async () => {
    const { store, profilesDir } = await storeAtTemp()
    await store.append('p1', [levelEvent])
    const file = await readFile(join(profilesDir, 'p1', 'journal', 'events.jsonl'), 'utf8').catch(
      () => null
    )
    expect(file).not.toBeNull()
  })

  it('serializes concurrent appends so every line stays intact', async () => {
    const { store, profilesDir } = await storeAtTemp()
    await Promise.all([
      store.append('p1', [issueEvent]),
      store.append('p1', [levelEvent, { ...levelEvent, id: 'e3' }])
    ])

    const text = await readFile(join(profilesDir, 'p1', 'journal', 'events.jsonl'), 'utf8')
    const lines = text.trim().split('\n')
    expect(lines).toHaveLength(3)
    for (const line of lines) {
      expect(() => {
        JSON.parse(line)
      }).not.toThrow()
    }
    expect((await store.read('p1')).events).toHaveLength(3)
  })

  it('keeps profiles isolated', async () => {
    const { store, profilesDir } = await storeAtTemp()
    await mkdir(join(profilesDir, 'p2'), { recursive: true })
    await store.append('p1', [issueEvent])
    await store.append('p2', [{ ...levelEvent, profileId: 'p2' }])

    expect((await store.read('p1')).events.map((event) => event.id)).toEqual(['e1'])
    expect((await store.read('p2')).events.map((event) => event.id)).toEqual(['e2'])
  })

  it('serializes exclusive read-plan-append tasks per profile', async () => {
    const { store } = await storeAtTemp()
    const order: string[] = []
    let release: (() => void) | null = null
    const gate = new Promise<void>((resolve) => {
      release = resolve
    })

    const first = store.runExclusive('p1', async () => {
      order.push('first:start')
      await gate
      order.push('first:end')
    })
    const second = store.runExclusive('p1', () => {
      order.push('second')
      return Promise.resolve()
    })

    await Promise.resolve()
    expect(order).toEqual(['first:start'])
    release!()
    await Promise.all([first, second])
    expect(order).toEqual(['first:start', 'first:end', 'second'])
  })
})
