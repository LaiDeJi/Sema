import { LANGUAGES, VARIETIES } from './languages'

/**
 * A weak model can read "write in Chinese (Simplified) (简体中文)" as "write
 * the language name" and fill every prose field with that label. Prompts say
 * this explicitly now; this detector keeps such an answer from being stored as
 * a real review. It matches whole labels only — real prose may mention a
 * language without being invalid.
 */
function normalized(value: string): string {
  return value.normalize('NFKC').replace(/\s+/g, ' ').trim().toLowerCase()
}

const languageLabels = new Set<string>()

function addLabel(value: string): void {
  const label = normalized(value)
  if (label.length > 0) languageLabels.add(label)
}

for (const language of LANGUAGES) {
  addLabel(language.id)
  addLabel(language.endonym)
  addLabel(language.englishName)
  if (language.englishName !== language.endonym) {
    addLabel(`${language.englishName} (${language.endonym})`)
  }
}
for (const variety of VARIETIES) {
  addLabel(variety.id)
  addLabel(variety.endonym)
  addLabel(variety.englishName)
}

export function isLanguageLabel(value: string): boolean {
  const label = normalized(value)
  return label.length > 0 && languageLabels.has(label)
}

/**
 * Whole-field sentinels and meta instructions. A model that has lost the thread
 * sometimes writes `test`, a bare `x`, a schema field name, or a note about the
 * field instead of learner-facing prose. Every test here is anchored to the
 * whole field: a real sentence that merely mentions "test", a single letter, or
 * a field name still passes.
 */
const PLACEHOLDER_SENTINELS = new Set([
  'test',
  'tests',
  'testing',
  'tbd',
  'todo',
  'fixme',
  'placeholder',
  'placeholder text',
  'sample',
  'sample text',
  'example',
  'example text',
  'dummy',
  'dummy text',
  'lorem ipsum',
  'lorem ipsum dolor sit amet',
  'field',
  'field name',
  'field value',
  'please confirm the field name',
  'please fill in the field',
  'please fill in this field',
  '请确认字段名',
  '请确认字段名称',
  '确认字段名',
  '确认字段名称',
  '请填写字段名',
  '请填写字段名称',
  '字段名',
  '字段名称',
  '字段值',
  '占位',
  '占位符',
  '占位文本',
  '占位内容',
  '测试',
  '测试文本',
  '测试内容',
  '示例',
  '示例文本',
  '示例内容',
  '待填写',
  '待补充'
])

const FIELD_NAME_PATTERN =
  /^(?:issues(?:\[\d+\]|\.\d+)?\.(?:category|explanation_l1|explanationl1|quote|suggested_fix|suggestedfix)|summary_l1|summaryl1|explanation_l1|explanationl1|suggested_fix|suggestedfix|category|quote)$/i

/** Anchored imperatives aimed at the output field, never at the writing. */
const META_INSTRUCTION_PATTERN =
  /^(?:please\s+)?(?:confirm|check|fill(?:\s+in)?|enter|provide|replace|update|use|write|insert|put)\s+(?:the\s+)?(?:field(?:\s+(?:name|value|content|text|here))?|placeholder|value|content|text|summary|explanation|category)(?:\s+here)?$/i

const CHINESE_META_INSTRUCTION_PATTERN =
  /^(?:请|请先|请务必)?(?:确认|填写|补全|替换|提供|输入)(?:一下)?(?:字段(?:名|名称|值|内容)?|占位符|占位文本|占位内容|摘要|解释|类别|内容|文本)(?:名称|的值|的内容)?$/u

const CHINESE_FIELD_SENTINEL_PATTERN =
  /^(?:字段|字段名|字段名称|字段值|占位|占位符|占位文本|占位内容|测试文本|测试内容|示例文本|示例内容|待填写|待补充)$/u

/** Code-comment and template fragments used as a whole field. */
const META_COMMENT_PATTERN = /^(?:\/\/|#|--|\/\*)\s*(?:todo|fixme|field|schema|placeholder)\b/iu
const TEMPLATE_PATTERN = /^(?:\{\{.*\}\}|<[^<>]{1,40}>|\[[^[\]]{1,40}\])$/su

function trimTerminalPunctuation(value: string): string {
  return value.replace(/[.!?。！？…]+$/u, '').trim()
}

export function isPlaceholderFeedbackText(value: string): boolean {
  const text = normalized(value)
  if (text.length === 0) return false

  const bare = trimTerminalPunctuation(text)
  if (PLACEHOLDER_SENTINELS.has(text) || PLACEHOLDER_SENTINELS.has(bare)) return true
  // A bare Latin letter, or the same letter repeated, is never feedback.
  if (/^[a-z]$/iu.test(bare) || /^(?:x+)$/iu.test(bare)) return true
  if (/^[\p{P}\p{S}\s]+$/u.test(text)) return true
  if (FIELD_NAME_PATTERN.test(bare)) return true
  if (META_INSTRUCTION_PATTERN.test(bare)) return true
  if (CHINESE_META_INSTRUCTION_PATTERN.test(bare)) return true
  if (CHINESE_FIELD_SENTINEL_PATTERN.test(bare)) return true
  if (META_COMMENT_PATTERN.test(text)) return true
  if (TEMPLATE_PATTERN.test(text)) return true
  return false
}

function isInvalidFeedbackText(value: string): boolean {
  return isLanguageLabel(value) || isPlaceholderFeedbackText(value)
}

/**
 * Field paths whose content is not learner-facing prose. `quote` and
 * `suggestedFix` are deliberately not checked here: a quote is target-language
 * text and a fix may legitimately be a single word or letter.
 */
export function invalidFeedbackFields(feedback: {
  summaryL1: string
  issues: readonly { category: string; explanationL1: string }[]
}): string[] {
  const invalid: string[] = []
  if (isInvalidFeedbackText(feedback.summaryL1)) invalid.push('summaryL1')
  feedback.issues.forEach((issue, index) => {
    if (isInvalidFeedbackText(issue.explanationL1)) invalid.push(`issues.${index}.explanationL1`)
    if (isInvalidFeedbackText(issue.category)) invalid.push(`issues.${index}.category`)
  })
  return invalid
}

/**
 * An improvement's teaching notes are L1 prose, so they get the same detector.
 * The improved text is target-language prose and is deliberately not checked.
 */
export function invalidImprovementFields(improvement: {
  notesL1: readonly string[]
  text: string
}): string[] {
  const invalid: string[] = []
  if (improvement.text.trim().length === 0) invalid.push('improvedText')
  improvement.notesL1.forEach((note, index) => {
    if (isInvalidFeedbackText(note)) invalid.push(`notesL1.${index}`)
  })
  return invalid
}
