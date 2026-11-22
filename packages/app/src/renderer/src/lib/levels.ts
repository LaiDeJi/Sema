import { frameworkById, type FrameworkId } from '@sema/shared'

/** The one UI copy language used for a catalog label. */
export type LevelLabelLanguage = 'zh' | 'en'

/**
 * A framework-qualified level, e.g. `CEFR B2` or `JLPT N2`. The catalog labels
 * already include HSK/JLPT/TOPIK names, so only the fallback CEFR scale needs
 * its framework prepended. Estimates and dismissals are never shown bare, even
 * after a target change.
 */
export function qualifiedLevelLabel(
  framework: FrameworkId,
  code: string,
  language: LevelLabelLanguage
): string {
  const catalog = frameworkById(framework)
  const label = catalog.levels.find((level) => level.code === code)?.label[language] ?? code
  return label.startsWith(catalog.name) ? label : `${catalog.name} ${label}`
}

/**
 * The bare level used by an action or the current selection, e.g. `B2` in
 * `改为 B2` / `你现在选的是 B1.`; impressions and evidence stay qualified.
 */
export function bareLevelLabel(
  framework: FrameworkId,
  code: string,
  language: LevelLabelLanguage
): string {
  const catalog = frameworkById(framework)
  const label = catalog.levels.find((level) => level.code === code)?.label[language] ?? code
  return label.startsWith(`${catalog.name} `) ? label.slice(catalog.name.length + 1) : label
}
