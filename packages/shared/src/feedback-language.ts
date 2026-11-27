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

/** Field paths whose content is a language label instead of learner-facing prose. */
export function invalidFeedbackFields(feedback: {
  summaryL1: string
  issues: readonly { category: string; explanationL1: string }[]
}): string[] {
  const invalid: string[] = []
  if (isLanguageLabel(feedback.summaryL1)) invalid.push('summaryL1')
  feedback.issues.forEach((issue, index) => {
    if (isLanguageLabel(issue.explanationL1)) invalid.push(`issues.${index}.explanationL1`)
    if (isLanguageLabel(issue.category)) invalid.push(`issues.${index}.category`)
  })
  return invalid
}
