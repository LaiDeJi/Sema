import { beforeEach, describe, expect, it } from 'vitest'
import type { TopicRefinement } from '@sema/shared'
import { clearTopicRunView, readTopicRunView, rememberTopicRunView } from './topic-run-view'

describe('topic run view', () => {
  beforeEach(() => {
    clearTopicRunView('p1')
    clearTopicRunView('p2')
  })

  it('keeps the reroll mode and refinement across a remount', () => {
    const refinement: TopicRefinement = { kind: 'request', text: '写一封邮件' }
    rememberTopicRunView('p1', { mode: 'reroll-one', refinement })
    expect(readTopicRunView('p1')).toEqual({ mode: 'reroll-one', refinement })
  })

  it("isolates one profile's run view from another profile", () => {
    rememberTopicRunView('p1', { mode: 'reroll-all', refinement: null })
    expect(readTopicRunView('p2')).toBeNull()
  })

  it('forgets a view when its run settles', () => {
    rememberTopicRunView('p1', { mode: 'reroll-one', refinement: null })
    clearTopicRunView('p1')
    expect(readTopicRunView('p1')).toBeNull()
  })
})
