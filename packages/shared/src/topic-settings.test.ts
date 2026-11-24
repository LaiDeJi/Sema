import { describe, expect, it } from 'vitest'
import type { ProfileSettings } from './profile'
import {
  resolveTargetVariety,
  topicBasisMatchesSettings,
  topicGenerationSettingsChanged
} from './topic-settings'
import type { TopicBasis } from './topics'

const profile: ProfileSettings = {
  schemaVersion: 1,
  id: 'p1',
  name: '林',
  l1: 'zh-Hans',
  targetLanguage: 'en',
  uiLanguage: 'zh-Hans',
  level: { framework: 'cefr', level: 'B1' },
  scenarios: [
    { kind: 'preset', id: 'daily' },
    { kind: 'custom', text: '给邻居的便条' }
  ]
}

const basis: TopicBasis = {
  level: profile.level,
  l1: profile.l1,
  targetLanguage: profile.targetLanguage,
  targetVariety: 'en-US',
  targetWords: 100,
  unit: 'word',
  scenarios: profile.scenarios,
  topCategories: [],
  usedTopicCount: 0,
  refinement: null
}

describe('topic generation settings', () => {
  it('resolves the stored variety or the language default', () => {
    expect(resolveTargetVariety('en')).toBe('en-US')
    expect(resolveTargetVariety('en', 'en-GB')).toBe('en-GB')
    expect(resolveTargetVariety('ja')).toBeUndefined()
  })

  it('treats an unset default and an explicit default as the same setting', () => {
    expect(topicGenerationSettingsChanged(profile, { ...profile, targetVariety: 'en-US' })).toBe(
      false
    )
    expect(topicGenerationSettingsChanged(profile, { ...profile, targetVariety: 'en-GB' })).toBe(
      true
    )
  })

  it('changes when level or scenarios change, and ignores UI-only fields', () => {
    expect(
      topicGenerationSettingsChanged(profile, {
        ...profile,
        level: { framework: 'cefr', level: 'B2' }
      })
    ).toBe(true)
    expect(
      topicGenerationSettingsChanged(profile, {
        ...profile,
        scenarios: [{ kind: 'preset', id: 'email' }]
      })
    ).toBe(true)
    const renamed: ProfileSettings = { ...profile, name: 'Lin', uiLanguage: 'en' }
    expect(topicGenerationSettingsChanged(profile, renamed)).toBe(false)
  })

  it('matches a saved basis against the profile only while the inputs agree', () => {
    expect(topicBasisMatchesSettings(basis, profile)).toBe(true)
    expect(topicBasisMatchesSettings(basis, { ...profile, targetVariety: 'en-GB' })).toBe(false)
    expect(
      topicBasisMatchesSettings(basis, {
        ...profile,
        scenarios: [...profile.scenarios, { kind: 'preset', id: 'travel' }]
      })
    ).toBe(false)
  })
})
