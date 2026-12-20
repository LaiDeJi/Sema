import { describe, expect, it } from 'vitest'
import en from '../locales/en.json'
import zh from '../locales/zh-CN.json'

/**
 * The topics surface ships en + zh-CN. Generated titles, prompts, why-lines,
 * and glosses are content, never keys; only chrome lives in these bundles.
 */
describe('profile language swap copy (#35)', () => {
  it('keeps the same profile keys in both shipped bundles', () => {
    expect(Object.keys(zh.profile).sort()).toEqual(Object.keys(en.profile).sort())
  })

  it('keeps the settled swap label and disabled hint', () => {
    expect(zh.profile.swap).toBe('交换语言')
    expect(en.profile.swap).toBe('Swap languages')
    expect(zh.profile.swapUnavailable).toBe('{{language}}暂不支持作为练习语言。')
    expect(en.profile.swapUnavailable).toBe(
      '{{language}} isn’t available as a practice language yet.'
    )
  })
})

describe('writing unit copy', () => {
  it('labels Korean character counts 자 in both bundles', () => {
    expect(zh.doc.unit.characterKo).toBe('자')
    expect(en.doc.unit.characterKo).toBe('자')
  })
})

describe('feedback highlight copy', () => {
  it('names the layer toggle without implying journal state', () => {
    expect(en.feedback.allMarks).toBe('Show all highlights')
    expect(zh.feedback.allMarks).toBe('显示全部标记')
  })
})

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

describe('settings connection copy (#30)', () => {
  it('keeps the settled Chinese summary and advanced copy', () => {
    expect(zh.settings.sharing).toBe('所有档案共用这个连接。')
    expect(zh.connection.change).toBe('更换')
    expect(zh.connection.test).toBe('测试连接')
    expect(zh.connection.advanced).toBe('高级选项')
    expect(zh.connection.advancedSet).toBe('已设置')
    expect(zh.connection.quirkJsonObject).toBe('仅 JSON 对象')
    expect(zh.connection.quirkNoResponseFormat).toBe('不支持 response_format')
  })

  it('keeps the settled save, unverified, and guard notes', () => {
    expect(zh.settings.saveEffect).toBe('保存后，下一次批改生效；正在进行的批改不受影响。')
    expect(zh.settings.unverifiedNote).toBe('连接已保存，但还没验证通过；批改可能失败。')
    expect(zh.connection.unverifiedNote).toContain('可以稍后在设置里重试。')
    expect(zh.settings.discardTitle).toBe('放弃未保存的连接修改？')
    expect(zh.settings.discardStay).toBe('继续编辑')
    expect(zh.settings.discardLeave).toBe('放弃')
  })

  it('keeps the settled advanced validation copy', () => {
    expect(zh.connection.errorJson).toBe('这段不是合法的 JSON 对象。')
    expect(zh.connection.errorReserved).toBe('不能覆盖 {{key}}；它由应用控制。')
    expect(zh.connection.errorEmpty).toBe('端点没有返回模型。手动填写模型 ID。')
    expect(zh.connection.draftUpdated).toBe('连接已被一次运行更新 —— 继续编辑，或重新测试。')
    expect(zh.connection.clearAdvanced).toBe('清除高级选项')
  })

  it('authors the English connection surface instead of falling back', () => {
    expect(en.settings.saveEffect).not.toBe('')
    expect(en.settings.discardTitle).not.toBe('')
    expect(en.connection.errorJson).not.toBe('')
    expect(en.connection.unverifiedNote).not.toContain('设置')
  })
})

describe('app-wide model and effort copy', () => {
  it('keeps the same effort labels in both shipped bundles', () => {
    expect(Object.keys(zh.connection.effort).sort()).toEqual(
      Object.keys(en.connection.effort).sort()
    )
  })

  it('keeps the provider default and translated provider-defined labels', () => {
    expect(zh.connection.providerDefault).toBe('服务商默认')
    expect(en.connection.providerDefault).toBe('Provider default')
    expect(zh.connection.reasoningEffort).toBe('推理强度')
    expect(en.connection.reasoningEffort).toBe('Reasoning effort')
    expect(zh.connection.effort.minimal).toBe('最低')
    expect(zh.connection.effort.none).toBe('无')
    expect(en.connection.effort.none).toBe('None')
    expect(en.connection.effort.xhigh).not.toBe('')
    expect(en.connection.effort.max).not.toBe('')
  })

  it('keeps the writing footer count-only', () => {
    for (const bundle of [zh, en]) {
      expect(Object.keys(bundle.writingStatus).sort()).toEqual(['count', 'label', 'progress'])
    }
  })

  it('drops the rail’s inline connection status and verify copy', () => {
    for (const key of ['connectionSaved', 'notConnected', 'verifying', 'verifyConnection']) {
      expect(zh.shell).not.toHaveProperty(key)
      expect(en.shell).not.toHaveProperty(key)
    }
  })
})

describe('topics copy', () => {
  it('has the same chrome keys in both shipped bundles', () => {
    expect(Object.keys(zh.topics).sort()).toEqual(Object.keys(en.topics).sort())
  })

  it('keeps the settled Chinese copy', () => {
    expect(zh.topics.adjust).toBe('调整')
    expect(zh.topics.rerollOne).toBe('换掉')
    expect(zh.topics.rerollAll).toBe('重新生成')
    expect(zh.topics.generate).toBe('生成')
    expect(zh.topics.starterShow).toBe('看一个开头示例')
    expect(zh.topics.useThis).toBe('用这篇')
    expect(zh.topics.continueWriting).toBe('继续写')
    expect(zh.topics.started).toBe('已开始 · {{count}}\u00a0{{unit}}')
    expect(zh.documents.topicBlock).toBe('题目')
    expect(zh.topics.scenarioNone).toBe('未选题材')
    expect(zh.topics.basisNotReadValue).toBe('不读取你正在写的正文')
    expect(zh.topics.generating).toBe('正在生成题目…')
    expect(zh.topics.generatingOne).toBe('正在生成题目…')
    expect(zh.topics.retry).toBe('重试')
    expect(zh.topics.checkConnection).toBe('检查连接')
  })

  it('authors the English surface rather than falling back to Chinese', () => {
    expect(en.topics.generating).toBe('Generating topics…')
    expect(en.topics.generatingOne).toBe('Generating a topic…')
    expect(en.topics.emptyAnother).toBe('Try another')
    expect(en.topics.basisNotReadValue).toBe('The text you are writing')
    expect(en.topics.scenarioNone).toBe('No scenario')
    expect(en.topics.continueWriting).toBe('Continue writing')
  })
})

describe('writing history copy', () => {
  it('has the same history keys in both shipped bundles', () => {
    expect(Object.keys(zh.history).sort()).toEqual(Object.keys(en.history).sort())
  })

  it('keeps the settled rail label and Chinese states', () => {
    expect(zh.shell.navHistory).toBe('写作记录')
    expect(zh.history.empty).toBe('还没有写过文章。去写作页开始第一篇。')
    expect(zh.history.startWriting).toBe('开始写作')
    expect(zh.history.words).toBe('{{count}}\u00a0{{unit}}')
  })

  it('authors the English surface instead of falling back', () => {
    expect(en.shell.navHistory).toBe('History')
    expect(en.history.subtitle).not.toBe('')
    expect(en.history.loadError).not.toContain('写作')
    expect(en.history.empty).not.toContain('写作')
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
    expect(zh.journal.levelProgress).toBe('再积累 {{n}} 篇')
    expect(zh.journal).not.toHaveProperty('levelBandLabel')
    expect(en.journal).not.toHaveProperty('levelBandLabel')
    expect(zh.journal.levelGoal).toBe('目标水平：{{level}}')
    expect(zh.journal.levelSlotsAria).toBe('最近 6 篇的首次估算：{{levels}}')
    expect(zh.journal.levelSlotTitle).toBe('首次估算 · {{date}} · {{level}}')
    expect(zh.journal.levelSuggestionEvidence).toBe(
      '最近 6 篇里，有 {{count}} 篇的首次估算为 {{evidence}}。你的目标水平是 {{goal}}。'
    )
    expect(zh.journal.levelSuggestionApply).toBe('提高到 {{level}}')
    expect(zh.journal.levelSuggestionKeep).toBe('先不改')
    expect(zh.journal.levelUndo).toBe('撤销')
    expect(zh.journal.levelSuggestionReview).toBe('重新查看')
    expect(zh.journal.levelSuggestionNote).toBe('估算仅供参考，不会自动改动你的目标水平。')
    expect(zh.journal.levelApplied).toBe('目标水平已改为 {{level}}。')
    expect(zh.journal.announceLevelApplied).toBe('目标水平已改为 {{level}}。')
    expect(zh.journal.announceLevelUndone).toBe('已撤销，目标水平恢复为 {{level}}。')
  })

  it('authors the English level copy instead of falling back', () => {
    expect(en.journal.levelSuggestionEvidence).toBe(
      'The first analyses of {{count}} of your last 6 essays put you at {{evidence}}. Your goal level is {{goal}}.'
    )
    expect(en.journal.levelSuggestionApply).toBe('Raise goal to {{level}}')
    expect(en.journal.levelSuggestionKeep).toBe('Not now')
    expect(en.journal.levelSuggestionReview).toBe('Show again')
    expect(en.journal.levelApplied).toBe('Goal level changed to {{level}}.')
    expect(en.journal.levelGoal).toBe('Goal level: {{level}}')
    expect(en.journal.levelSlotsAria).toBe('First analyses of your last 6 essays: {{levels}}')
    expect(en.journal.levelSlotTitle).toBe('First analysis · {{date}} · {{level}}')
  })

  it('keeps the goal level label and hint in both bundles', () => {
    expect(zh.profile.levelWithFramework).toBe('目标水平 · {{framework}}')
    expect(en.profile.levelWithFramework).toBe('Goal level · {{framework}}')
    expect(zh.profile.levelHint).toBe(
      '你希望写到的水平。批改、范文、选题和专项练习都按它来；估算不会自动改动它。'
    )
    expect(en.profile.levelHint).toBe(
      'The level you want to write at. Feedback, model texts, topics, and drills follow it. Estimates never change it.'
    )
  })
})
