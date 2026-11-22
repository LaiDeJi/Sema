/**
 * On-disk id safety. Every id that becomes a file or directory name is
 * checked, so a renderer or journal value can never escape the profile tree.
 */
export const ID_PATTERN = /^[A-Za-z0-9_-]+$/

export function safeId(value: string, label: string): string {
  if (!ID_PATTERN.test(value)) throw new Error(`${label}-invalid`)
  return value
}
