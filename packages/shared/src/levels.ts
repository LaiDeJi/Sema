import { z } from 'zod'
import { LanguageIdSchema, type LanguageId } from './languages'

/**
 * Framework-scoped level catalog (docs/design/onboarding-profiles.md and
 * docs/design/new-document-panel.md).
 *
 * Chinese targets use HSK 3.0, Japanese JLPT, Korean TOPIK; every other target
 * falls back to CEFR. The profile stores framework + level code; labels and
 * descriptors live here, never in settings.json.
 */
export const FRAMEWORK_IDS = ['hsk', 'jlpt', 'topik', 'cefr'] as const
export type FrameworkId = (typeof FRAMEWORK_IDS)[number]

/**
 * Framework-qualified reference used by profiles and level estimates:
 * the code is only meaningful inside its scale (5 = HSK 5, B1 = CEFR B1).
 */
export const LevelRefSchema = z.object({
  framework: z.enum(FRAMEWORK_IDS),
  level: z.string().min(1)
})
export type LevelRef = z.infer<typeof LevelRefSchema>

export const LevelSchema = z.object({
  /** Stable stored code, e.g. "5", "N3", "B1", or the combined "7-9". */
  code: z.string().min(1),
  /** Framework-qualified display label, e.g. "HSK 5" or "B1". */
  label: z.object({ zh: z.string().min(1), en: z.string().min(1) }),
  /** Short band descriptor shown beside the code, e.g. 中高级. */
  descriptor: z.object({ zh: z.string().min(1), en: z.string().min(1) })
})
export type Level = z.infer<typeof LevelSchema>

export const FrameworkSchema = z.object({
  id: z.enum(FRAMEWORK_IDS),
  /** Scale name used in `目标水平 · <name>` and framework-qualified estimates. */
  name: z.string().min(1),
  /**
   * Target languages governed by this scale. Empty means the fallback scale
   * for every target that no other framework names.
   */
  targetLanguages: z.array(LanguageIdSchema),
  /** Middle band; switching the target language resets the level to this code. */
  middle: z.string().min(1),
  levels: z.array(LevelSchema).min(1),
  /** Sema's suggested practice minimum, keyed by level code. */
  practiceMinimums: z.record(z.string(), z.number().int().positive())
})
export type LevelFramework = z.infer<typeof FrameworkSchema>

export const LEVEL_FRAMEWORKS: readonly LevelFramework[] = [
  {
    id: 'hsk',
    name: 'HSK',
    targetLanguages: ['zh-Hans', 'zh-Hant'],
    middle: '5',
    levels: [
      {
        code: '1',
        label: { zh: 'HSK 1', en: 'HSK 1' },
        descriptor: { zh: '入门', en: 'Beginner' }
      },
      { code: '2', label: { zh: 'HSK 2', en: 'HSK 2' }, descriptor: { zh: '基础', en: 'Basic' } },
      {
        code: '3',
        label: { zh: 'HSK 3', en: 'HSK 3' },
        descriptor: { zh: '初级', en: 'Elementary' }
      },
      {
        code: '4',
        label: { zh: 'HSK 4', en: 'HSK 4' },
        descriptor: { zh: '中级', en: 'Intermediate' }
      },
      {
        code: '5',
        label: { zh: 'HSK 5', en: 'HSK 5' },
        descriptor: { zh: '中高级', en: 'Upper-intermediate' }
      },
      {
        code: '6',
        label: { zh: 'HSK 6', en: 'HSK 6' },
        descriptor: { zh: '高级', en: 'Advanced' }
      },
      {
        code: '7-9',
        label: { zh: 'HSK 7–9', en: 'HSK 7–9' },
        descriptor: { zh: '精通', en: 'Mastery' }
      }
    ],
    practiceMinimums: {
      '1': 20,
      '2': 40,
      '3': 60,
      '4': 80,
      '5': 120,
      '6': 200,
      '7-9': 400
    }
  },
  {
    id: 'jlpt',
    name: 'JLPT',
    targetLanguages: ['ja'],
    middle: 'N3',
    levels: [
      {
        code: 'N5',
        label: { zh: 'JLPT N5', en: 'JLPT N5' },
        descriptor: { zh: '入门', en: 'Beginner' }
      },
      {
        code: 'N4',
        label: { zh: 'JLPT N4', en: 'JLPT N4' },
        descriptor: { zh: '基础', en: 'Basic' }
      },
      {
        code: 'N3',
        label: { zh: 'JLPT N3', en: 'JLPT N3' },
        descriptor: { zh: '中级', en: 'Intermediate' }
      },
      {
        code: 'N2',
        label: { zh: 'JLPT N2', en: 'JLPT N2' },
        descriptor: { zh: '中高级', en: 'Upper-intermediate' }
      },
      {
        code: 'N1',
        label: { zh: 'JLPT N1', en: 'JLPT N1' },
        descriptor: { zh: '高级', en: 'Advanced' }
      }
    ],
    practiceMinimums: {
      N5: 50,
      N4: 80,
      N3: 120,
      N2: 160,
      N1: 200
    }
  },
  {
    id: 'topik',
    name: 'TOPIK',
    targetLanguages: ['ko'],
    middle: '3',
    levels: [
      {
        code: '1',
        label: { zh: 'TOPIK 1', en: 'TOPIK 1' },
        descriptor: { zh: '入门', en: 'Beginner' }
      },
      {
        code: '2',
        label: { zh: 'TOPIK 2', en: 'TOPIK 2' },
        descriptor: { zh: '基础', en: 'Basic' }
      },
      {
        code: '3',
        label: { zh: 'TOPIK 3', en: 'TOPIK 3' },
        descriptor: { zh: '中级', en: 'Intermediate' }
      },
      {
        code: '4',
        label: { zh: 'TOPIK 4', en: 'TOPIK 4' },
        descriptor: { zh: '中高级', en: 'Upper-intermediate' }
      },
      {
        code: '5',
        label: { zh: 'TOPIK 5', en: 'TOPIK 5' },
        descriptor: { zh: '高级', en: 'Advanced' }
      },
      {
        code: '6',
        label: { zh: 'TOPIK 6', en: 'TOPIK 6' },
        descriptor: { zh: '精通', en: 'Mastery' }
      }
    ],
    practiceMinimums: {
      '1': 40,
      '2': 80,
      '3': 120,
      '4': 200,
      '5': 300,
      '6': 500
    }
  },
  {
    id: 'cefr',
    name: 'CEFR',
    targetLanguages: [],
    middle: 'B1',
    levels: [
      {
        code: 'A1',
        label: { zh: 'A1', en: 'A1' },
        descriptor: { zh: '入门', en: 'Beginner' }
      },
      {
        code: 'A2',
        label: { zh: 'A2', en: 'A2' },
        descriptor: { zh: '基础', en: 'Elementary' }
      },
      {
        code: 'B1',
        label: { zh: 'B1', en: 'B1' },
        descriptor: { zh: '中级', en: 'Intermediate' }
      },
      {
        code: 'B2',
        label: { zh: 'B2', en: 'B2' },
        descriptor: { zh: '中高级', en: 'Upper-intermediate' }
      },
      {
        code: 'C1',
        label: { zh: 'C1', en: 'C1' },
        descriptor: { zh: '高级', en: 'Advanced' }
      },
      {
        code: 'C2',
        label: { zh: 'C2', en: 'C2' },
        descriptor: { zh: '精通', en: 'Mastery' }
      }
    ],
    practiceMinimums: {
      A1: 30,
      A2: 50,
      B1: 100,
      B2: 150,
      C1: 220,
      C2: 300
    }
  }
]

const frameworkByIdMap = new Map(LEVEL_FRAMEWORKS.map((framework) => [framework.id, framework]))

export function frameworkById(id: FrameworkId): LevelFramework {
  const framework = frameworkByIdMap.get(id)
  if (!framework) throw new Error(`Unknown level framework: ${id}`)
  return framework
}

/** The scale that governs a target language; CEFR is the fallback. */
export function frameworkForLanguage(language: LanguageId): LevelFramework {
  return (
    LEVEL_FRAMEWORKS.find((framework) => framework.targetLanguages.includes(language)) ??
    frameworkById('cefr')
  )
}

export function levelFor(framework: FrameworkId, code: string): Level {
  const level = frameworkById(framework).levels.find((entry) => entry.code === code)
  if (!level) throw new Error(`Unknown ${framework} level: ${code}`)
  return level
}

/** The level a target switch resets to: the scale's middle band. */
export function defaultLevelForLanguage(language: LanguageId): {
  framework: FrameworkId
  level: string
} {
  const framework = frameworkForLanguage(language)
  return { framework: framework.id, level: framework.middle }
}

/** Sema's suggested practice minimum for a framework-qualified level. */
export function suggestedPracticeMinimum(framework: FrameworkId, code: string): number {
  levelFor(framework, code)
  const target = frameworkById(framework).practiceMinimums[code]
  if (target === undefined) throw new Error(`No practice minimum for ${framework} ${code}`)
  return target
}
