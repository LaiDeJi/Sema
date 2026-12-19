import { foldTypography } from '@sema/shared'

export interface DiffRun {
  text: string
  /** True for wording the improvement changed; never an error judgement. */
  changed: boolean
}

export interface ImprovementDiff {
  original: DiffRun[]
  improved: DiffRun[]
}

/**
 * Language-agnostic tokenizer for display-only diffing. Latin words stay
 * whole; CJK scripts are split per character so a changed clause does not
 * highlight an entire paragraph. Whitespace and punctuation are tokens too.
 * An ellipsis run (`...` or `…`) is one token so typography folding can call
 * the two forms the same wording instead of aligning three dot tokens
 * against one ellipsis character.
 */
const TOKEN_PATTERN =
  /\p{Script=Han}|\p{Script=Hiragana}|\p{Script=Katakana}|\p{Script=Hangul}|\.{3,}|\u2026+|[\p{L}\p{N}]+(?:['’][\p{L}\p{N}]+)*|\s+|[^\s]/gu

function tokenize(text: string): string[] {
  return text.match(TOKEN_PATTERN) ?? []
}

function isWhitespace(token: string): boolean {
  return /^\s+$/u.test(token)
}

function pushRun(runs: DiffRun[], text: string, changed: boolean): void {
  if (text.length === 0) return
  const last = runs.at(-1)
  if (last && last.changed === changed) last.text += text
  else runs.push({ text, changed })
}

function isInlineWhitespaceRun(run: DiffRun): boolean {
  return !run.changed && /^[ \t]+$/u.test(run.text)
}

/**
 * A changed word, inline whitespace, then another changed word is one visual
 * edit. Fold the whitespace into that changed run so adjacent words share one
 * highlight or strike, while punctuation and line breaks still split runs.
 */
function coalesceChangedRuns(runs: DiffRun[]): DiffRun[] {
  const coalesced: DiffRun[] = []
  for (let index = 0; index < runs.length; index += 1) {
    const run = runs[index]!
    if (!run.changed) {
      pushRun(coalesced, run.text, false)
      continue
    }

    let text = run.text
    while (
      index + 2 < runs.length &&
      isInlineWhitespaceRun(runs[index + 1]!) &&
      runs[index + 2]!.changed
    ) {
      text += runs[index + 1]!.text + runs[index + 2]!.text
      index += 2
    }
    pushRun(coalesced, text, true)
  }
  return coalesced
}

/**
 * Word-level longest-common-subsequence diff between the learner's draft and
 * the improved text. The output is only a reading aid: unchanged prose stays
 * plain, replaced words get a grey strike in the original column, and improved
 * words get green marking in the improved column. The green marks the model's
 * wording, not an error.
 */
export function improvementDiff(before: string, after: string): ImprovementDiff {
  const left = tokenize(before)
  const right = tokenize(after)
  // Raw tokens stay in the output; folding is only the LCS comparison key so
  // curly/straight quotes, apostrophes, dash glyphs, and ellipses never mark
  // a change.
  const leftKeys = left.map(foldTypography)
  const rightKeys = right.map(foldTypography)
  const width = right.length + 1
  const table = new Uint32Array((left.length + 1) * width)

  for (let i = left.length - 1; i >= 0; i -= 1) {
    for (let j = right.length - 1; j >= 0; j -= 1) {
      table[i * width + j] =
        leftKeys[i] === rightKeys[j]
          ? table[(i + 1) * width + j + 1]! + 1
          : Math.max(table[(i + 1) * width + j]!, table[i * width + j + 1]!)
    }
  }

  const original: DiffRun[] = []
  const improved: DiffRun[] = []
  let i = 0
  let j = 0
  while (i < left.length && j < right.length) {
    if (leftKeys[i] === rightKeys[j]) {
      pushRun(original, left[i]!, false)
      pushRun(improved, right[j]!, false)
      i += 1
      j += 1
    } else if (table[(i + 1) * width + j]! >= table[i * width + j + 1]!) {
      pushRun(original, left[i]!, !isWhitespace(left[i]!))
      i += 1
    } else {
      pushRun(improved, right[j]!, !isWhitespace(right[j]!))
      j += 1
    }
  }
  while (i < left.length) {
    pushRun(original, left[i]!, !isWhitespace(left[i]!))
    i += 1
  }
  while (j < right.length) {
    pushRun(improved, right[j]!, !isWhitespace(right[j]!))
    j += 1
  }

  return {
    original: coalesceChangedRuns(original),
    improved: coalesceChangedRuns(improved)
  }
}
