import { describe, expect, it } from 'vitest'
import type { DocumentVersion, Issue, RunState } from '@sema/shared'
import {
  categoryCounts,
  categoryFilterAfterSelection,
  correctnessReportForText,
  filteredIssues,
  latestCorrectnessReport,
  liveFiledIssueCount,
  reviewKeyAction,
  reviewParagraphs,
  seenCountForIssue,
  versionLabel,
  versionLabels
} from './review'

function issue(id: string, start: number, end: number): Issue {
  return {
    id,
    quote: 'q',
    start,
    end,
    category: '时态',
    suggestedFix: 'fix',
    explanationL1: '解释'
  }
}

describe('version labels', () => {
  it('numbers versions from 1 in document order, oldest first', () => {
    expect(versionLabels([{ id: 'a' }, { id: 'b' }, { id: 'c' }])).toEqual([
      { id: 'a', number: 1, label: 'v1' },
      { id: 'b', number: 2, label: 'v2' },
      { id: 'c', number: 3, label: 'v3' }
    ])
  })

  it('reads back one version label by id, and null for an unknown id', () => {
    const versions = [{ id: 'a' }, { id: 'b' }]
    expect(versionLabel(versions, 'b')).toBe('v2')
    expect(versionLabel(versions, 'missing')).toBeNull()
  })
})

describe('category filters', () => {
  const issues = [
    { ...issue('i3', 30, 33), category: '用词' },
    { ...issue('i1', 0, 2), category: '时态' },
    { ...issue('i2', 10, 12), category: '时态' },
    { ...issue('i4', 40, 43), category: '时态 ' }
  ]

  it('counts exact category strings in first-appearance order', () => {
    expect(categoryCounts(issues)).toEqual([
      { category: '用词', count: 1 },
      { category: '时态', count: 2 },
      { category: '时态 ', count: 1 }
    ])
  })

  it('narrows to one exact category in document order', () => {
    expect(filteredIssues(issues, '时态').map((entry) => entry.id)).toEqual(['i1', 'i2'])
    expect(filteredIssues(issues, '时态 ').map((entry) => entry.id)).toEqual(['i4'])
  })

  it('keeps every issue in document order when no filter is set', () => {
    expect(filteredIssues(issues, null).map((entry) => entry.id)).toEqual(['i1', 'i2', 'i3', 'i4'])
  })

  it('resets the filter only when a selected issue is outside it', () => {
    expect(categoryFilterAfterSelection('时态', { category: '用词' })).toBeNull()
    expect(categoryFilterAfterSelection('时态', { category: '时态' })).toBe('时态')
    expect(categoryFilterAfterSelection(null, { category: '用词' })).toBeNull()
  })
})

describe('j / k gating', () => {
  const plain = { tagName: 'BUTTON', isContentEditable: false }
  const key = (
    value: string,
    modifiers: Partial<Record<'altKey' | 'ctrlKey' | 'metaKey', boolean>> = {}
  ) => ({
    key: value,
    altKey: false,
    ctrlKey: false,
    metaKey: false,
    ...modifiers
  })

  it('maps j to next and k to previous outside fields', () => {
    expect(reviewKeyAction(key('j'), plain)).toBe('next')
    expect(reviewKeyAction(key('k'), plain)).toBe('previous')
    expect(reviewKeyAction(key('J'), plain)).toBe('next')
    expect(reviewKeyAction(key('K'), plain)).toBe('previous')
  })

  it('ignores other keys and keyboard shortcuts', () => {
    expect(reviewKeyAction(key('a'), plain)).toBeNull()
    expect(reviewKeyAction(key('j', { metaKey: true }), plain)).toBeNull()
    expect(reviewKeyAction(key('k', { ctrlKey: true }), plain)).toBeNull()
    expect(reviewKeyAction(key('j', { altKey: true }), plain)).toBeNull()
  })

  it('never moves the queue while focus is in an input, textarea, select, or editable', () => {
    for (const target of [
      { tagName: 'INPUT' },
      { tagName: 'input' },
      { tagName: 'TEXTAREA' },
      { tagName: 'SELECT' },
      { tagName: 'DIV', isContentEditable: true },
      { tagName: 'SPAN', isContentEditable: true }
    ]) {
      expect(reviewKeyAction(key('j'), target)).toBeNull()
      expect(reviewKeyAction(key('k'), target)).toBeNull()
    }
  })
})

describe('seen chips', () => {
  it('shows a count only when the journal has seen the issue at least twice', () => {
    const counts = { twice: 2, thrice: 3, once: 1 }
    expect(seenCountForIssue(counts, 'twice')).toBe(2)
    expect(seenCountForIssue(counts, 'thrice')).toBe(3)
    expect(seenCountForIssue(counts, 'once')).toBeNull()
    expect(seenCountForIssue(counts, 'missing')).toBeNull()
  })

  it('renders no chip before the read finishes or after it fails', () => {
    expect(seenCountForIssue(null, 'twice')).toBeNull()
    expect(seenCountForIssue({ twice: 7 }, 'twice')).toBe(7)
  })
})

describe('review paragraphs', () => {
  it('splits the immutable text at newlines and keeps plain runs together', () => {
    const paragraphs = reviewParagraphs('First line\nSecond line', [])
    expect(paragraphs).toHaveLength(2)
    expect(paragraphs[0]?.segments).toEqual([{ text: 'First line', issueId: null }])
    expect(paragraphs[1]?.segments).toEqual([{ text: 'Second line', issueId: null }])
  })

  it('splits a paragraph around an issue and marks only the quote', () => {
    const paragraphs = reviewParagraphs('Last weekend I go to a shop.', [issue('i1', 15, 17)])
    expect(paragraphs[0]?.segments).toEqual([
      { text: 'Last weekend I ', issueId: null },
      { text: 'go', issueId: 'i1' },
      { text: ' to a shop.', issueId: null }
    ])
  })

  it('keeps a mark that starts at the paragraph start or ends at its end', () => {
    expect(reviewParagraphs('go now', [issue('i1', 0, 2)])[0]?.segments).toEqual([
      { text: 'go', issueId: 'i1' },
      { text: ' now', issueId: null }
    ])
    expect(reviewParagraphs('go now', [issue('i1', 3, 6)])[0]?.segments).toEqual([
      { text: 'go ', issueId: null },
      { text: 'now', issueId: 'i1' }
    ])
  })

  it('splits a mark that crosses a newline into one fragment per paragraph', () => {
    // "I go\nto a shop" with a span over "go\nto".
    const paragraphs = reviewParagraphs('I go\nto a shop', [issue('i1', 2, 7)])
    expect(paragraphs[0]?.segments.at(-1)).toEqual({ text: 'go', issueId: 'i1' })
    expect(paragraphs[1]?.segments[0]).toEqual({ text: 'to', issueId: 'i1' })
  })

  it('gives overlapping text to the earlier issue so no character renders twice', () => {
    const paragraphs = reviewParagraphs('abcdef', [issue('i1', 1, 4), issue('i2', 2, 5)])
    expect(paragraphs[0]?.segments).toEqual([
      { text: 'a', issueId: null },
      { text: 'bcd', issueId: 'i1' },
      { text: 'e', issueId: 'i2' },
      { text: 'f', issueId: null }
    ])
  })

  it('ignores an out-of-range or empty span instead of breaking the report', () => {
    const paragraphs = reviewParagraphs('abc', [issue('bad', 2, 9), issue('empty', 1, 1)])
    expect(paragraphs[0]?.segments).toEqual([{ text: 'abc', issueId: null }])
  })

  it('keeps an empty paragraph visible', () => {
    expect(reviewParagraphs('a\n\nb', [])).toHaveLength(3)
    expect(reviewParagraphs('a\n\nb', [])[1]?.segments).toEqual([{ text: '', issueId: null }])
  })
})

describe('live filing line', () => {
  const run: RunState = {
    runId: 'r1',
    profileId: 'p1',
    documentId: 'd1',
    status: 'settled',
    issuesReceived: 1,
    elapsedMs: 900,
    slow: false,
    failure: null,
    documentVersionId: 'v1',
    issueCount: 1,
    filedIssueCount: 0
  }

  it('shows the count only for the version the live run settled', () => {
    expect(liveFiledIssueCount(run, { id: 'v1' })).toBe(0)
    expect(liveFiledIssueCount(run, { id: 'v0' })).toBeNull()
  })

  it('hides it when no run settled or the report is only restored', () => {
    expect(liveFiledIssueCount({ ...run, status: 'failed' }, { id: 'v1' })).toBeNull()
    expect(liveFiledIssueCount({ ...run, documentVersionId: null }, { id: 'v1' })).toBeNull()
    expect(liveFiledIssueCount(null, { id: 'v1' })).toBeNull()
  })

  it('hides it when the click reused a saved report without a model call', () => {
    expect(liveFiledIssueCount({ ...run, reused: true }, { id: 'v1' })).toBeNull()
  })
})

describe('saved correctness report lookup', () => {
  function version(overrides: Partial<DocumentVersion> = {}): DocumentVersion {
    return {
      id: 'v1',
      documentId: 'd1',
      reviewedAt: '2026-11-21T08:00:00.000Z',
      text: 'A late latte.',
      issues: [],
      summaryL1: '整体清楚。',
      estimatedLevel: { framework: 'cefr', level: 'B1' },
      wordCount: 3,
      model: 'model-a',
      elapsedMs: 1000,
      ...overrides
    }
  }

  it('matches only a valid correctness report on exactly the live text', () => {
    const older = version({ id: 'v1', text: 'First draft.' })
    const latest = version({ id: 'v2', text: 'Second draft.' })
    expect(correctnessReportForText([older, latest], 'First draft.')?.id).toBe('v1')
    expect(correctnessReportForText([older, latest], 'Third draft.')).toBeNull()
  })

  it('never treats an improvement version as a correctness result', () => {
    const improvement = version({
      id: 'v2',
      mode: 'improvement',
      summaryL1: undefined,
      estimatedLevel: undefined,
      improvement: {
        text: 'A polished late latte.',
        notesL1: ['提示一。', '提示二。', '提示三。'],
        goalLevel: { framework: 'cefr', level: 'B1' }
      }
    })
    expect(correctnessReportForText([improvement], 'A late latte.')).toBeNull()
    expect(latestCorrectnessReport([improvement])).toBeNull()
  })

  it('skips an invalid stored report and finds the latest valid one', () => {
    const valid = version({ id: 'v1' })
    const invalid = version({ id: 'v2', summaryL1: 'test' })
    expect(latestCorrectnessReport([valid, invalid])?.id).toBe('v1')
    expect(correctnessReportForText([valid, invalid], 'A late latte.')?.id).toBe('v1')
  })
})
