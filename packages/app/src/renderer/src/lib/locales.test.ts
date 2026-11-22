import { describe, expect, it } from 'vitest'
import en from '../locales/en.json'
import zh from '../locales/zh-CN.json'

/**
 * The topics surface ships en + zh-CN. Generated titles, prompts, why-lines,
 * and glosses are content, never keys; only chrome lives in these bundles.
 */
describe('drill history copy', () => {
  it('has the same drill keys in both shipped bundles', () => {
    expect(Object.keys(zh.drills).sort()).toEqual(Object.keys(en.drills).sort())
  })

  it('keeps the settled Chinese empty state', () => {
    expect(zh.drills.historyEmpty).toBe('还没有练习记录。完成一轮练习后，这里会保留每一轮。')
  })

  it('authors the English empty state instead of falling back', () => {
    expect(en.drills.historyEmpty).toBe(
      'No practice history yet. Each round you finish is kept here.'
    )
  })

  it('keeps the settled length forms', () => {
    expect(zh.drills.summaryLength).toBe('{{chosen}} 选 · {{actual}} 题')
    expect(zh.drills.summaryLengthEarly).toBe('{{chosen}} 选 · {{recorded}} / {{actual}} 题')
  })

  it('names both history exits', () => {
    expect(zh.drills.backRange).toBe('返回专项练习')
    expect(zh.drills.backHistory).toBe('返回练习记录')
    expect(en.drills.backRange).not.toBe('')
    expect(en.drills.backHistory).not.toBe('')
  })
})

describe('topics copy', () => {
  it('has the same chrome keys in both shipped bundles', () => {
    expect(Object.keys(zh.topics).sort()).toEqual(Object.keys(en.topics).sort())
  })

  it('keeps the settled Chinese copy', () => {
    expect(zh.topics.adjust).toBe('调整')
    expect(zh.topics.rerollOne).toBe('换掉')
    expect(zh.topics.rerollAll).toBe('换一批')
    expect(zh.topics.previousBatch).toBe('上一批')
    expect(zh.topics.starterShow).toBe('看一个句型')
    expect(zh.topics.useThis).toBe('用这篇')
    expect(zh.topics.continueWriting).toBe('继续写')
    expect(zh.topics.started).toBe('已开始 · {{count}} {{unit}}')
    expect(zh.documents.topicBlock).toBe('题目')
    expect(zh.topics.scenarioNone).toBe('未选题材')
    expect(zh.topics.basisNotReadValue).toBe('不读取你正在写的正文')
    expect(zh.topics.generating).toBe('正在生成题目…')
    expect(zh.topics.retry).toBe('重试')
    expect(zh.topics.checkConnection).toBe('检查连接')
  })

  it('authors the English surface rather than falling back to Chinese', () => {
    expect(en.topics.emptyAnother).toBe('Try another')
    expect(en.topics.basisNotReadValue).toBe('The text you are writing')
    expect(en.topics.scenarioNone).toBe('No scenario')
    expect(en.topics.continueWriting).toBe('Continue writing')
  })
})

describe('level impression copy', () => {
  it('keeps the same level keys in both shipped bundles', () => {
    const levelKeys = (bundle: typeof zh | typeof en): string[] =>
      Object.keys(bundle.journal)
        .filter((key) => key.startsWith('level') || key.startsWith('announceLevel'))
        .sort()
    expect(levelKeys(zh)).toEqual(levelKeys(en))
  })

  it('keeps the settled Chinese evidence and action copy', () => {
    expect(zh.journal.levelProgress).toBe('再积累 {{n}} 次')
    expect(zh.journal.levelSuggestionEvidence).toBe(
      '最近 6 次批改里，有 {{count}} 次认为你到了 {{evidence}}。你现在选的是 {{current}}。'
    )
    expect(zh.journal.levelSuggestionApply).toBe('改为 {{level}}')
    expect(zh.journal.levelSuggestionKeep).toBe('先不改')
    expect(zh.journal.levelUndo).toBe('撤销')
    expect(zh.journal.levelSuggestionReview).toBe('重新查看')
    expect(zh.journal.levelSuggestionNote).toBe('估算仅供参考，不会自动改动你的水平。')
  })

  it('authors the English level copy instead of falling back', () => {
    expect(en.journal.levelSuggestionEvidence).toBe(
      '{{count}} of your last 6 reviews put you at {{evidence}}. You chose {{current}}.'
    )
    expect(en.journal.levelSuggestionApply).toBe('Change to {{level}}')
    expect(en.journal.levelSuggestionKeep).toBe('Not now')
    expect(en.journal.levelSuggestionReview).toBe('Show again')
  })
})
