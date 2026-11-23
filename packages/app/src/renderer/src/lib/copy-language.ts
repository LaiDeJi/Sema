/**
 * Pure copy-bundle mapping, free of i18n so the boot language can be picked
 * before i18next initialises (#32). `zh-Hans` / `zh-CN` get Simplified Chinese
 * copy; every other locale English.
 */
function isSimplifiedChineseTag(tag: string): boolean {
  return (
    tag === 'zh-hans' || tag.startsWith('zh-hans-') || tag === 'zh-cn' || tag.startsWith('zh-cn-')
  )
}

function isTraditionalChineseTag(tag: string): boolean {
  if (tag === 'zh-hant' || tag.startsWith('zh-hant-')) return true
  const parts = tag.split('-')
  return parts[0] === 'zh' && parts.some((part) => ['tw', 'hk', 'mo'].includes(part))
}

/** `zh-Hans` / `zh-CN` get Simplified Chinese copy; every other locale English. */
export function copyLanguageFor(code: string): 'zh-CN' | 'en' {
  return isSimplifiedChineseTag(code.trim().toLowerCase()) ? 'zh-CN' : 'en'
}

/** English itself is a shipped copy, not the untranslated fallback. */
export function usesFallbackCopy(code: string): boolean {
  const tag = code.trim().toLowerCase()
  return !isSimplifiedChineseTag(tag) && tag !== 'en' && !tag.startsWith('en-')
}

export { isSimplifiedChineseTag, isTraditionalChineseTag }
