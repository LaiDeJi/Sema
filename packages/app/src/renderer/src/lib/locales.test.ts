import { describe, expect, it } from 'vitest'
import en from '../locales/en.json'
import zh from '../locales/zh-CN.json'

/**
 * The topics surface ships en + zh-CN. Generated titles, prompts, why-lines,
 * and glosses are content, never keys; only chrome lives in these bundles.
 */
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
