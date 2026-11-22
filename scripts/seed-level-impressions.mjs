import { mkdir, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

/**
 * Seed for the #29 Electron smoke: level impressions, one-step suggestions,
 * dismissal, framework mismatch, and zero-issue reviews (level events with no
 * issue rows). Usage: node scripts/seed-level-impressions.mjs <userDataDir>
 */
const root = process.argv[2]
if (!root) throw new Error('usage: seed-level-impressions.mjs <userDataDir> [mockBaseUrl]')
const mockBaseUrl = process.argv[3] ?? 'http://127.0.0.1:11435'

await rm(root, { recursive: true, force: true })
for (const id of ['p1', 'p2', 'p3', 'p4']) {
  await mkdir(join(root, 'profiles', id, 'journal'), { recursive: true })
}

const now = new Date()
const DAY = 24 * 60 * 60 * 1000
function daysAgo(days, hour = 12) {
  const date = new Date(now.getTime() - days * DAY)
  date.setHours(hour, 0, 0, 0)
  return date.toISOString()
}

function levelEvent(id, profileId, at, framework, level) {
  return {
    v: 1,
    id,
    kind: 'level',
    profileId,
    documentId: 'doc1',
    documentVersionId: 'v1',
    filedAt: at,
    source: 'feedback',
    framework,
    level
  }
}

// p1: six CEFR impressions, five B2 and one B1, spanning 24 days. None has an
// issue event: zero-issue reviews still count.
const p1Events = [
  levelEvent('p1-l1', 'p1', daysAgo(30), 'cefr', 'B2'),
  levelEvent('p1-l2', 'p1', daysAgo(25), 'cefr', 'B1'),
  levelEvent('p1-l3', 'p1', daysAgo(20), 'cefr', 'B2'),
  levelEvent('p1-l4', 'p1', daysAgo(15), 'cefr', 'B2'),
  levelEvent('p1-l5', 'p1', daysAgo(10), 'cefr', 'B2'),
  levelEvent('p1-l6', 'p1', daysAgo(6), 'cefr', 'B2')
]

// p2: JLPT profile with four JLPT impressions (three N2, one N3) and two CEFR
// events from an older target; only the JLPT ones may appear.
const p2Events = [
  levelEvent('p2-l1', 'p2', daysAgo(28), 'jlpt', 'N2'),
  levelEvent('p2-l2', 'p2', daysAgo(21), 'jlpt', 'N2'),
  levelEvent('p2-l3', 'p2', daysAgo(14), 'jlpt', 'N2'),
  levelEvent('p2-l4', 'p2', daysAgo(7), 'jlpt', 'N3'),
  levelEvent('p2-c1', 'p2', daysAgo(5), 'cefr', 'B2'),
  levelEvent('p2-c2', 'p2', daysAgo(2), 'cefr', 'B2')
]

// p3: the same six-band evidence, but `先不改` is stored for CEFR B2.
const p3Events = [
  levelEvent('p3-l1', 'p3', daysAgo(30), 'cefr', 'B2'),
  levelEvent('p3-l2', 'p3', daysAgo(25), 'cefr', 'B2'),
  levelEvent('p3-l3', 'p3', daysAgo(20), 'cefr', 'B2'),
  levelEvent('p3-l4', 'p3', daysAgo(15), 'cefr', 'B2'),
  levelEvent('p3-l5', 'p3', daysAgo(10), 'cefr', 'B2'),
  levelEvent('p3-l6', 'p3', daysAgo(6), 'cefr', 'B2')
]

// p4: six agreeing impressions crammed into five days. The span fails, so no
// suggestion appears.
const p4Events = [
  levelEvent('p4-l1', 'p4', daysAgo(5), 'cefr', 'B2'),
  levelEvent('p4-l2', 'p4', daysAgo(4), 'cefr', 'B2'),
  levelEvent('p4-l3', 'p4', daysAgo(3), 'cefr', 'B2'),
  levelEvent('p4-l4', 'p4', daysAgo(2), 'cefr', 'B2'),
  levelEvent('p4-l5', 'p4', daysAgo(1), 'cefr', 'B2'),
  levelEvent('p4-l6', 'p4', daysAgo(0), 'cefr', 'B2')
]

for (const [id, events] of [
  ['p1', p1Events],
  ['p2', p2Events],
  ['p3', p3Events],
  ['p4', p4Events]
]) {
  await writeFile(
    join(root, 'profiles', id, 'journal', 'events.jsonl'),
    `${events.map((event) => JSON.stringify(event)).join('\n')}\n`
  )
}

const profiles = [
  {
    schemaVersion: 1,
    id: 'p1',
    name: '林',
    l1: 'zh-Hans',
    targetLanguage: 'en',
    uiLanguage: 'zh-Hans',
    level: { framework: 'cefr', level: 'B1' },
    scenarios: []
  },
  {
    schemaVersion: 1,
    id: 'p2',
    name: '陳',
    l1: 'zh-Hans',
    targetLanguage: 'ja',
    uiLanguage: 'zh-Hans',
    level: { framework: 'jlpt', level: 'N3' },
    scenarios: []
  },
  {
    schemaVersion: 1,
    id: 'p3',
    name: '佐藤',
    l1: 'ja',
    targetLanguage: 'en',
    uiLanguage: 'zh-Hans',
    level: { framework: 'cefr', level: 'B1' },
    scenarios: [],
    levelSuggestionDismissal: {
      at: daysAgo(2),
      framework: 'cefr',
      level: 'B2'
    }
  },
  {
    schemaVersion: 1,
    id: 'p4',
    name: '短',
    l1: 'zh-Hans',
    targetLanguage: 'en',
    uiLanguage: 'zh-Hans',
    level: { framework: 'cefr', level: 'B1' },
    scenarios: []
  }
]

for (const profile of profiles) {
  await writeFile(
    join(root, 'profiles', profile.id, 'settings.json'),
    `${JSON.stringify(profile, null, 2)}\n`
  )
}

await writeFile(
  join(root, 'profiles.json'),
  `${JSON.stringify(
    { schemaVersion: 1, activeId: 'p1', order: profiles.map((profile) => profile.id) },
    null,
    2
  )}\n`
)

await writeFile(
  join(root, 'connections.json'),
  `${JSON.stringify(
    {
      schemaVersion: 1,
      connection: {
        name: 'Local',
        baseUrl: mockBaseUrl,
        resolvedBaseUrl: null,
        modelId: 'test-model',
        credentialId: 'cred-1',
        verifiedAt: '2026-11-01T00:00:00.000Z'
      }
    },
    null,
    2
  )}\n`
)

console.log(`seeded level impressions into ${root}`)
