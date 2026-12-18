import { describe, expect, it } from 'vitest'
import { assessImprovement, droppedNoteEvidence } from './improvement-check'
import { orderImprovementNotes } from './improvement-order'

const notes = ['过去时保持一致。', '段落顺序更自然。', '句子衔接更清楚。']

function words(count: number, seed = 'word'): string {
  return Array.from({ length: count }, (_, index) => `${seed}${index}`).join(' ')
}

describe('improvement completeness', () => {
  it('accepts a complete improvement that keeps length and paragraphs', () => {
    const source = [
      'First paragraph with a clear opening.',
      'Second paragraph with details.',
      'Third paragraph closes the story.'
    ].join('\n')
    const improved = [
      'First paragraph with a clearer opening.',
      'Second paragraph keeps the details.',
      'Third paragraph closes the story.'
    ].join('\n')

    expect(
      assessImprovement({
        sourceText: source,
        improvedText: improved,
        notesL1: notes,
        unit: 'word'
      })
    ).toEqual({ complete: true, reasons: [], droppedNotes: [] })
  })

  it('rejects the observed 280-to-38 word collapse', () => {
    const result = assessImprovement({
      sourceText: words(280),
      improvedText: words(38, 'short'),
      notesL1: notes,
      unit: 'word'
    })

    expect(result.complete).toBe(false)
    expect(result.reasons).toContain('source-output-collapse')
    expect(result.droppedNotes).toEqual([])
  })

  it('rejects a 280-to-38 CJK character collapse with character counting', () => {
    const result = assessImprovement({
      sourceText: '字'.repeat(280),
      improvedText: '短'.repeat(38),
      notesL1: notes,
      unit: 'character'
    })

    expect(result.complete).toBe(false)
    expect(result.reasons).toContain('source-output-collapse')
    expect(result.droppedNotes).toEqual([])
  })

  it('accepts a full-length improvement whose paragraphs are combined freely', () => {
    const source = Array.from({ length: 9 }, (_, line) => words(30, `line${line}word`)).join('\n')
    const improved = source.replace(/\n/gu, ' ')

    const result = assessImprovement({
      sourceText: source,
      improvedText: improved,
      notesL1: notes,
      unit: 'word'
    })

    expect(result).toEqual({ complete: true, reasons: [], droppedNotes: [] })
  })

  it('rejects an output that explodes far beyond the draft', () => {
    const result = assessImprovement({
      sourceText: words(80),
      improvedText: words(400, 'long'),
      notesL1: notes,
      unit: 'word'
    })

    expect(result.complete).toBe(false)
    expect(result.reasons).toContain('target-length')
    expect(result.droppedNotes).toEqual([])
  })

  it('drops a teaching note that quotes text absent from both the draft and the improvement', () => {
    const result = assessImprovement({
      sourceText: 'I walked in that morning and ordered a latte.',
      improvedText: 'I walked in that morning and ordered a latte.',
      notesL1: ['把「never appears in either text」改成了更自然的表达。', ...notes.slice(0, 2)],
      unit: 'word'
    })

    expect(result.complete).toBe(true)
    expect(result.reasons).toEqual([])
    expect(result.droppedNotes).toEqual([{ index: 0, reason: 'notesL1.0.quote-not-found' }])
  })

  it('keeps short quoted L1 grammar terms readable without flagging them', () => {
    const source = 'I walked in that morning and ordered a latte.'
    const result = assessImprovement({
      sourceText: source,
      improvedText: source,
      notesL1: ['把「过去时」保持一致。', ...notes.slice(0, 2)],
      unit: 'word'
    })

    expect(result).toEqual({ complete: true, reasons: [], droppedNotes: [] })
  })

  it('accepts a note that quotes the draft with typographic punctuation', () => {
    const source =
      "Requiring service would waste students' time – and the school's money – before graduation."
    const result = assessImprovement({
      sourceText: source,
      improvedText: source,
      notesL1: [
        '“waste students’ time — and the school’s money”用了两个并列宾语，注意破折号前后的对称。',
        ...notes.slice(0, 2)
      ],
      unit: 'word'
    })

    expect(result).toEqual({ complete: true, reasons: [], droppedNotes: [] })
  })

  it('accepts a long quote trimmed with an ellipsis', () => {
    const source =
      'From my perspective, I highly disagree that public high school students should complete a year of community service before graduation.'
    const result = assessImprovement({
      sourceText: source,
      improvedText: source,
      notesL1: [
        '开头“From my perspective, I highly disagree…”语气太缓和，观点句应更直接。',
        ...notes.slice(0, 2)
      ],
      unit: 'word'
    })

    expect(result).toEqual({ complete: true, reasons: [], droppedNotes: [] })
  })

  it('accepts a note that nests a quotation from the draft', () => {
    const source = 'She asked, “Hey, do you need a hand?” and then left.'
    const result = assessImprovement({
      sourceText: source,
      improvedText: source,
      notesL1: ['对话里“asked, “Hey, do you need a hand?””的引语位置自然。', ...notes.slice(0, 2)],
      unit: 'word'
    })

    expect(result).toEqual({ complete: true, reasons: [], droppedNotes: [] })
  })

  it('drops text invented after an ellipsis and keeps the other notes', () => {
    const source = 'I highly disagree that students should complete a year of community service.'
    const result = assessImprovement({
      sourceText: source,
      improvedText: source,
      notesL1: [
        '“I highly disagree…schools should pay every student a salary”改变了原意。',
        ...notes.slice(0, 2)
      ],
      unit: 'word'
    })

    expect(result.complete).toBe(true)
    expect(result.reasons).toEqual([])
    expect(result.droppedNotes).toEqual([{ index: 0, reason: 'notesL1.0.quote-not-found' }])
  })

  it('keeps fatal reasons and droppable notes separate', () => {
    const result = assessImprovement({
      sourceText: words(280),
      improvedText: words(38, 'short'),
      notesL1: ['把「never appears in either text」改成了更自然的表达。', ...notes.slice(0, 2)],
      unit: 'word'
    })

    expect(result.complete).toBe(false)
    expect(result.reasons).toEqual(['source-output-collapse'])
    expect(result.droppedNotes).toEqual([{ index: 0, reason: 'notesL1.0.quote-not-found' }])
  })

  it('accepts an improvement whose notes were all dropped', () => {
    const result = assessImprovement({
      sourceText: 'I walked in that morning and ordered a latte.',
      improvedText: 'I walked in that morning and ordered a latte.',
      notesL1: [
        '把「never appears in either text」改成了更自然的表达。',
        '另一个「also invented wording here」也不存在。'
      ],
      unit: 'word'
    })

    expect(result.complete).toBe(true)
    expect(result.reasons).toEqual([])
    expect(result.droppedNotes).toEqual([
      { index: 0, reason: 'notesL1.0.quote-not-found' },
      { index: 1, reason: 'notesL1.1.quote-not-found' }
    ])
  })
})

describe('teaching-note essay order', () => {
  it('orders notes by where their quoted passage appears in the improved essay', () => {
    const longFirst =
      'The first paragraph is now clear and specific enough to read, and every sentence carries one idea that the next sentence can build on without effort.'
    const second = 'The second paragraph fixed the mistake with care.'
    const third = 'The third paragraph became concise and direct.'
    const source =
      'The first paragraph is rough. The second paragraph has a mistake. The third paragraph is wordy.'
    const improved = `${longFirst} ${second} ${third}`
    const notes = [
      `第三条：把「${third}」改得更自然。`,
      `没有引用的提示甲。`,
      `没有引用的提示乙。`,
      `第一条：把「${longFirst}」改得更清楚。`,
      `第二条：把「${second}」改得更简洁。`
    ]

    expect(
      orderImprovementNotes({ sourceText: source, improvedText: improved, notesL1: notes })
    ).toEqual([
      `第一条：把「${longFirst}」改得更清楚。`,
      `第二条：把「${second}」改得更简洁。`,
      `第三条：把「${third}」改得更自然。`,
      '没有引用的提示甲。',
      '没有引用的提示乙。'
    ])
  })

  it('anchors a removed passage from the draft at its essay position', () => {
    const source =
      'Opening words remain. The clumsy middle clause gets removed. Closing words remain.'
    const improved = 'Opening words remain. A new middle clause appears. Closing words remain.'
    const notes = [
      '把「Closing words remain.」保留得更自然。',
      '删去「The clumsy middle clause gets removed.」，段落更紧凑。',
      '把「Opening words remain.」改了标点。'
    ]

    expect(
      orderImprovementNotes({ sourceText: source, improvedText: improved, notesL1: notes })
    ).toEqual([
      '把「Opening words remain.」改了标点。',
      '删去「The clumsy middle clause gets removed.」，段落更紧凑。',
      '把「Closing words remain.」保留得更自然。'
    ])
  })

  it('anchors short target-language quotes and single-quoted passages', () => {
    const source = 'I go to a cafe every weekend and eat a lot of cake.'
    const improved = 'I went to a cozy cafe every weekend and ate many cakes.'
    const notes = [
      '把「every weekend」后的节奏改得更顺。',
      "把 'ate many cakes' 改成更自然的搭配。",
      '把「go」改成「went」，过去时更准确。'
    ]

    expect(
      orderImprovementNotes({ sourceText: source, improvedText: improved, notesL1: notes })
    ).toEqual([
      '把「go」改成「went」，过去时更准确。',
      '把「every weekend」后的节奏改得更顺。',
      "把 'ate many cakes' 改成更自然的搭配。"
    ])
  })
})

describe('dropped-note evidence', () => {
  const source =
    'The school should not require students to complete a year of community service before graduation.'

  it('tags a translated quote as Han and keeps its similarity low', () => {
    const evidence = droppedNoteEvidence(
      0,
      '把「学校不应该要求学生参加社区服务」改成了更直接的表达。',
      source,
      source
    )

    expect(evidence).toMatchObject({ index: 0, script: 'han' })
    expect(evidence?.similarity).toBeLessThan(0.5)
  })

  it('reports a high ratio for a paraphrase of the draft', () => {
    const evidence = droppedNoteEvidence(
      0,
      '把「school should not require every student to complete community service」改得更简洁。',
      source,
      source
    )

    expect(evidence).toMatchObject({ index: 0, script: 'latin' })
    expect(evidence?.similarity).toBeGreaterThan(0.5)
  })

  it('reports a low ratio for invented wording', () => {
    const evidence = droppedNoteEvidence(
      0,
      '把「purple elephants dance on the moon every Tuesday」改成了更自然的表达。',
      source,
      source
    )

    expect(evidence).toMatchObject({ index: 0, script: 'latin' })
    expect(evidence?.similarity).toBeLessThan(0.5)
  })

  it('returns null when every quoted fragment exists in one of the texts', () => {
    expect(droppedNoteEvidence(0, '“community service”用得自然。', source, source)).toBeNull()
  })
})
