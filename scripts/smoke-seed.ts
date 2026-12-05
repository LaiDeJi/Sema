import { mkdir, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { ConnectionFile } from '../packages/shared/src/connection.ts'
import type {
  Document,
  DocumentKind,
  DocumentTimestamp,
  TipTapDocument
} from '../packages/shared/src/documents.ts'
import type { Issue } from '../packages/shared/src/feedback.ts'
import type {
  JournalEvent,
  JournalIssueEvent,
  JournalLevelEvent
} from '../packages/shared/src/journal.ts'
import type { ProfileSettings } from '../packages/shared/src/profile.ts'
import type { ScenarioId } from '../packages/shared/src/scenarios.ts'

/** The one app-level `profiles.json`; shared has no schema for this file. */
interface ProfilesFile {
  schemaVersion: 1
  activeId: string
  order: string[]
}

const root = process.argv[2]
if (!root) throw new Error('usage: seed.mjs <userDataDir> [mockBaseUrl]')
const mockBaseUrl = process.argv[3] ?? 'http://127.0.0.1:11435'

await rm(root, { recursive: true, force: true })
await mkdir(join(root, 'profiles', 'p1', 'documents'), { recursive: true })
await mkdir(join(root, 'profiles', 'p1', 'journal'), { recursive: true })
await mkdir(join(root, 'profiles', 'p2'), { recursive: true })
await mkdir(join(root, 'profiles', 'p3', 'documents'), { recursive: true })
await mkdir(join(root, 'profiles', 'p3', 'journal'), { recursive: true })

const SEED_ANCHOR = new Date(2026, 10, 21, 12)
const seedShiftMs = Date.now() - SEED_ANCHOR.getTime()

function localIso(year: number, monthIndex: number, day: number, hour = 12): string {
  // The fixture is a story relative to "now". Fixed calendar dates would drift
  // out of the 8-week and 6-month windows as the seed ages, so shift every
  // timestamp by the same offset from the authored anchor.
  const authored = new Date(year, monthIndex, day, hour)
  return new Date(authored.getTime() + seedShiftMs).toISOString()
}

type TargetSnapshot = Pick<
  JournalIssueEvent,
  'sentence' | 'sentenceStart' | 'sentenceEnd' | 'targetStart' | 'targetEnd'
>

function snapshot(text: string, start: number, end: number): TargetSnapshot {
  let boundary = -1
  for (let i = Math.min(start - 1, text.length - 1); i >= 0; i -= 1) {
    if (/[.!?。！？…\n]/u.test(text[i]!)) {
      boundary = i
      break
    }
  }
  let sentenceStart = boundary < 0 ? 0 : boundary + 1
  while (sentenceStart < text.length && /\s/u.test(text[sentenceStart]!)) sentenceStart += 1
  let sentenceEnd = text.length
  for (let i = end; i < text.length; i += 1) {
    if (/[.!?。！？…\n]/u.test(text[i]!)) {
      sentenceEnd = i + 1
      break
    }
  }
  while (sentenceEnd > sentenceStart && /\s/u.test(text[sentenceEnd - 1]!)) sentenceEnd -= 1
  return {
    sentence: text.slice(sentenceStart, sentenceEnd),
    sentenceStart,
    sentenceEnd,
    targetStart: start - sentenceStart,
    targetEnd: end - sentenceStart
  }
}

interface IssueSpec {
  id: string
  quote: string
  category: string
  fix: string
  explanation: string
  from?: number
}

function makeIssue(text: string, spec: IssueSpec): Issue {
  const start = text.indexOf(spec.quote, spec.from ?? 0)
  if (start < 0) throw new Error(`quote not found: ${spec.quote}`)
  const end = start + spec.quote.length
  return {
    id: spec.id,
    quote: spec.quote,
    start,
    end,
    category: spec.category,
    suggestedFix: spec.fix,
    explanationL1: spec.explanation
  }
}

const text1 = 'Last weekend I go to a coffee shop. Later I buy a latte.'
const issues1 = [
  makeIssue(text1, {
    id: 'i1-go',
    quote: 'go',
    category: '时态',
    fix: 'went',
    explanation: '上周末的事用过去时。'
  }),
  makeIssue(text1, {
    id: 'i1-coffee',
    quote: 'coffee',
    category: '用词',
    fix: 'coffee shop',
    explanation: '这里指咖啡店，用 coffee shop 更自然。'
  })
]

const text2 =
  'Yesterday I went to a shop. I buyed a latte and it was good. The barista ask me a question. I answered quick and leave. The coffee were hot. I look forward to see you.'
const issues2 = [
  makeIssue(text2, {
    id: 'i2-buyed',
    quote: 'buyed',
    category: '时态',
    fix: 'bought',
    explanation: 'buy 的过去式是 bought。'
  }),
  makeIssue(text2, {
    id: 'i2-ask',
    quote: 'ask',
    category: '时态',
    fix: 'asked',
    explanation: '整段在讲昨天，用过去时。'
  }),
  makeIssue(text2, {
    id: 'i2-question',
    quote: 'question',
    category: '用词',
    fix: 'a question about the menu',
    explanation: '这里把问题说清楚更自然。'
  }),
  makeIssue(text2, {
    id: 'i2-quick',
    quote: 'quick',
    category: '副词',
    fix: 'quickly',
    explanation: '修饰动词 answered 要用副词。'
  }),
  makeIssue(text2, {
    id: 'i2-leave',
    quote: 'leave',
    category: '时态',
    fix: 'left',
    explanation: '和前面的 answered 保持一致，用过去时。'
  }),
  makeIssue(text2, {
    id: 'i2-were',
    quote: 'were',
    category: '主谓一致',
    fix: 'was',
    explanation: 'coffee 是单数，be 动词用 was。'
  }),
  makeIssue(text2, {
    id: 'i2-coffee',
    quote: 'coffee',
    category: '名词',
    fix: 'coffee',
    explanation: 'coffee 作不可数名词。'
  }),
  makeIssue(text2, {
    id: 'i2-hot',
    quote: 'hot',
    category: '形容词',
    fix: 'hot',
    explanation: '这里可以用 hot，但最好说 the coffee was hot。'
  }),
  makeIssue(text2, {
    id: 'i2-the',
    quote: 'The',
    category: '冠词',
    fix: 'A',
    explanation: '第一次提到 barista 用 a。',
    from: text2.indexOf('The barista')
  }),
  makeIssue(text2, {
    id: 'i2-answered',
    quote: 'answered',
    category: '拼写',
    fix: 'answered',
    explanation: '拼写正确，但可以换成 replied。'
  }),
  makeIssue(text2, {
    id: 'i2-forward',
    quote: 'forward',
    category: '搭配',
    fix: 'forward',
    explanation: 'look forward to 后面接动名词。'
  }),
  makeIssue(text2, {
    id: 'i2-see',
    quote: 'see',
    category: '介词',
    fix: 'seeing',
    explanation: 'look forward to 里的 to 是介词，后面用 seeing。'
  })
]

function working(text: string): TipTapDocument {
  return { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] }
}

const doc1: Document = {
  schemaVersion: 1,
  id: 'doc1',
  meta: {
    title: 'A Late Latte',
    kind: 'free',
    targetWords: 100,
    unit: 'word',
    createdAt: localIso(2026, 4, 1, 9),
    updatedAt: localIso(2026, 10, 20, 10)
  },
  working: working(text2),
  versions: [
    {
      id: 'v1-seed',
      documentId: 'doc1',
      reviewedAt: localIso(2026, 4, 1, 10),
      text: text1,
      issues: issues1,
      summaryL1: '整体清楚，注意过去时和用词。',
      estimatedLevel: { framework: 'cefr', level: 'B1' },
      wordCount: 11,
      model: 'deepseek-chat',
      elapsedMs: 4200
    },
    {
      id: 'v2-seed',
      documentId: 'doc1',
      reviewedAt: localIso(2026, 10, 20, 10),
      text: text2,
      issues: issues2,
      summaryL1: '叙述完整，问题集中在过去时和搭配。',
      estimatedLevel: { framework: 'cefr', level: 'B1' },
      wordCount: 43,
      model: 'deepseek-chat',
      elapsedMs: 5100
    }
  ]
}

await writeFile(
  join(root, 'profiles', 'p1', 'documents', 'doc1.json'),
  `${JSON.stringify(doc1, null, 2)}\n`
)

// Practice documents that already used a topic: #23 must exclude these keys
// and show their titles as "do not repeat" to the generator.
function usedTopicDocument(
  id: string,
  key: string,
  title: string,
  prompt: string,
  scenarioId: ScenarioId,
  updatedAt: DocumentTimestamp
): Document {
  return {
    schemaVersion: 1,
    id,
    meta: {
      title,
      kind: 'practice',
      scenarioId,
      targetWords: 100,
      unit: 'word',
      createdAt: updatedAt,
      updatedAt,
      topic: {
        key,
        title,
        prompt,
        whyL1: '这篇已经写过，不要重复。',
        generatedAt: updatedAt
      }
    },
    working: { type: 'doc', content: [{ type: 'paragraph' }] },
    versions: []
  }
}

const usedDoc1 = usedTopicDocument(
  'doc-used-1',
  'used-topic-1',
  'A used market story',
  'Describe the used market story in detail.',
  'daily',
  localIso(2026, 10, 20, 9)
)
const usedDoc2 = usedTopicDocument(
  'doc-used-2',
  'used-topic-2',
  'A used email about a train',
  'Write a used email about a delayed train.',
  'email',
  localIso(2026, 10, 21, 9)
)
await writeFile(
  join(root, 'profiles', 'p1', 'documents', 'doc-used-1.json'),
  `${JSON.stringify(usedDoc1, null, 2)}\n`
)
await writeFile(
  join(root, 'profiles', 'p1', 'documents', 'doc-used-2.json'),
  `${JSON.stringify(usedDoc2, null, 2)}\n`
)

interface SeedIssueEventInput {
  documentId: string
  versionId: string
  title: string
  kind: DocumentKind
  text: string
  issue: Issue
  filedAt: DocumentTimestamp
}

const events: JournalEvent[] = []
let eventCounter = 0
function buildIssueEvent({
  documentId,
  versionId,
  title,
  kind,
  text,
  issue,
  filedAt
}: SeedIssueEventInput): JournalIssueEvent {
  eventCounter += 1
  return {
    v: 1,
    id: `seed-e${eventCounter}`,
    kind: 'issue',
    profileId: 'p1',
    documentId,
    documentVersionId: versionId,
    documentTitle: title,
    documentKind: kind,
    filedAt,
    source: 'feedback',
    ...snapshot(text, issue.start, issue.end),
    issue
  }
}

function levelEvent(
  filedAt: DocumentTimestamp,
  documentId = 'doc1',
  versionId = 'v2-seed'
): JournalLevelEvent {
  eventCounter += 1
  return {
    v: 1,
    id: `seed-e${eventCounter}`,
    kind: 'level',
    profileId: 'p1',
    documentId,
    documentVersionId: versionId,
    filedAt,
    source: 'feedback',
    framework: 'cefr',
    level: 'B1'
  }
}

const byIssue = new Map<string, Issue>(issues2.map((issue) => [issue.id, issue]))
const recent: ReadonlyArray<readonly [string, string]> = [
  ['2026-11-18', 'i2-buyed'],
  ['2026-11-15', 'i2-hot'],
  ['2026-11-12', 'i2-ask'],
  ['2026-11-10', 'i2-question'],
  ['2026-11-05', 'i2-quick'],
  ['2026-10-28', 'i2-were'],
  ['2026-10-25', 'i2-leave'],
  ['2026-10-20', 'i2-the'],
  ['2026-10-12', 'i2-answered'],
  ['2026-10-02', 'i2-coffee'],
  ['2026-11-09', 'i2-see'],
  ['2026-11-07', 'i2-forward']
]
for (const [day, issueId] of recent) {
  const [year, month, date] = day.split('-').map(Number)
  events.push(
    buildIssueEvent({
      documentId: 'doc1',
      versionId: 'v2-seed',
      title: 'A Late Latte',
      kind: 'free',
      text: text2,
      issue: byIssue.get(issueId)!,
      filedAt: localIso(year!, month! - 1, date!)
    })
  )
}

// A source whose document is gone; the row keeps its snapshot.
eventCounter += 1
events.push({
  v: 1,
  id: `seed-e${eventCounter}`,
  kind: 'issue',
  profileId: 'p1',
  documentId: 'gone-doc',
  documentVersionId: 'gone-version',
  documentTitle: 'Lost Draft',
  documentKind: 'practice',
  filedAt: localIso(2026, 10, 14),
  source: 'feedback',
  sentence: 'The lost sentence still reads.',
  sentenceStart: 0,
  sentenceEnd: 29,
  targetStart: 4,
  targetEnd: 8,
  issue: {
    id: 'gone-issue',
    quote: 'lost',
    start: 4,
    end: 8,
    category: '语序',
    suggestedFix: 'missing',
    explanationL1: '这条记录保留原来的原文快照。'
  }
})

events.push(
  buildIssueEvent({
    documentId: 'doc1',
    versionId: 'v1-seed',
    title: 'A Late Latte',
    kind: 'free',
    text: text1,
    issue: issues1[0]!,
    filedAt: localIso(2026, 7, 12)
  }),
  buildIssueEvent({
    documentId: 'doc1',
    versionId: 'v1-seed',
    title: 'A Late Latte',
    kind: 'free',
    text: text1,
    issue: issues1[1]!,
    filedAt: localIso(2026, 4, 1, 11)
  })
)

// One review per settle, including the older and current months. The four
// recent settlements are separate essays; the two older ones belong to doc1.
events.push(
  levelEvent(localIso(2026, 10, 18), 'doc-level-1'),
  levelEvent(localIso(2026, 10, 10), 'doc-level-2'),
  levelEvent(localIso(2026, 9, 20), 'doc-level-3'),
  levelEvent(localIso(2026, 8, 30), 'doc-level-4'),
  levelEvent(localIso(2026, 7, 12), 'doc1', 'v1-seed'),
  levelEvent(localIso(2026, 4, 1, 11), 'doc1', 'v1-seed')
)

// The 形容词 row is excluded. The header, band, and badge must all drop it.
const excludedTarget = events.find((event) => event.kind === 'issue' && event.issue.id === 'i2-hot')
events.push({
  v: 1,
  id: 'seed-x1',
  kind: 'exclusion',
  profileId: 'p1',
  documentId: 'doc1',
  filedAt: localIso(2026, 10, 18, 13),
  source: 'feedback',
  targetEventId: excludedTarget!.id,
  action: 'exclude',
  outcome: 'agreed',
  reasonL1: '模型也认为这里不算错误。',
  at: localIso(2026, 10, 18, 13)
})

await writeFile(
  join(root, 'profiles', 'p1', 'journal', 'events.jsonl'),
  events.map((event) => JSON.stringify(event)).join('\n') + '\n'
)

const p1: ProfileSettings = {
  schemaVersion: 1,
  id: 'p1',
  name: '林',
  l1: 'zh-Hans',
  targetLanguage: 'en',
  targetVariety: 'en-GB',
  uiLanguage: 'zh-Hans',
  level: { framework: 'cefr', level: 'B1' },
  scenarios: [
    { kind: 'preset', id: 'daily' },
    { kind: 'preset', id: 'email' },
    { kind: 'preset', id: 'travel' }
  ]
}
const p2: ProfileSettings = {
  schemaVersion: 1,
  id: 'p2',
  name: 'Empty',
  l1: 'ja',
  targetLanguage: 'en',
  uiLanguage: 'en',
  level: { framework: 'cefr', level: 'A2' },
  scenarios: []
}
await writeFile(join(root, 'profiles', 'p1', 'settings.json'), `${JSON.stringify(p1, null, 2)}\n`)
await writeFile(join(root, 'profiles', 'p2', 'settings.json'), `${JSON.stringify(p2, null, 2)}\n`)

// A profile with one ordinary issue and no exclusions: the first header form.
const p3: ProfileSettings = {
  schemaVersion: 1,
  id: 'p3',
  name: '小周',
  l1: 'zh-Hans',
  targetLanguage: 'en',
  uiLanguage: 'zh-Hans',
  level: { framework: 'cefr', level: 'A2' },
  scenarios: []
}
const issue3 = makeIssue(text1, {
  id: 'i3-go',
  quote: 'go',
  category: '时态',
  fix: 'went',
  explanation: '过去的事用 went。'
})
const doc3: Document = {
  schemaVersion: 1,
  id: 'doc3',
  meta: {
    title: 'One Draft',
    kind: 'free',
    targetWords: 50,
    unit: 'word',
    createdAt: localIso(2026, 10, 1, 9),
    updatedAt: localIso(2026, 10, 1, 10)
  },
  working: working(text1),
  versions: [
    {
      id: 'v3-seed',
      documentId: 'doc3',
      reviewedAt: localIso(2026, 10, 1, 10),
      text: text1,
      issues: [issue3],
      summaryL1: '只有一个过去时问题。',
      estimatedLevel: { framework: 'cefr', level: 'A2' },
      wordCount: 11,
      model: 'deepseek-chat',
      elapsedMs: 2000
    }
  ]
}
await writeFile(join(root, 'profiles', 'p3', 'settings.json'), `${JSON.stringify(p3, null, 2)}\n`)
await writeFile(
  join(root, 'profiles', 'p3', 'documents', 'doc3.json'),
  `${JSON.stringify(doc3, null, 2)}\n`
)
const event3 = buildIssueEvent({
  documentId: 'doc3',
  versionId: 'v3-seed',
  title: 'One Draft',
  kind: 'free',
  text: text1,
  issue: issue3,
  filedAt: localIso(2026, 10, 1, 10)
})
event3.profileId = 'p3'
const level3: JournalLevelEvent = {
  v: 1,
  id: 'p3-l1',
  kind: 'level',
  profileId: 'p3',
  documentId: 'doc3',
  documentVersionId: 'v3-seed',
  filedAt: localIso(2026, 10, 1, 10),
  source: 'feedback',
  framework: 'cefr',
  level: 'A2'
}
await writeFile(
  join(root, 'profiles', 'p3', 'journal', 'events.jsonl'),
  `${JSON.stringify(event3)}\n${JSON.stringify(level3)}\n`
)

await writeFile(
  join(root, 'profiles.json'),
  `${JSON.stringify(
    { schemaVersion: 1, activeId: 'p1', order: ['p1', 'p2', 'p3'] } satisfies ProfilesFile,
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
        verifiedAt: '2026-11-01T00:00:00.000Z',
        providerOptions: { reasoningEffort: 'high' }
      }
    } satisfies ConnectionFile,
    null,
    2
  )}\n`
)

console.log(`seeded ${events.length} events into ${root}`)
