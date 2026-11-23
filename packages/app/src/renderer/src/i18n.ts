import i18n from 'i18next'
import { initReactI18next } from 'react-i18next'
import en from './locales/en.json'
import zhCN from './locales/zh-CN.json'
import { copyLanguageFor } from './lib/copy-language'

// The boot copy follows the OS locale so an en-US machine never flashes the
// zh-CN fallback; App applies the active profile's language at runtime.
void i18n.use(initReactI18next).init({
  resources: {
    en: { translation: en },
    'zh-CN': { translation: zhCN }
  },
  lng: copyLanguageFor(navigator.language),
  fallbackLng: 'en',
  interpolation: {
    escapeValue: false
  }
})

export default i18n
