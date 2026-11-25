import i18n from './i18n'
import '@fontsource/inter/400.css'
import '@fontsource/inter/500.css'
import '@fontsource/inter/600.css'
import '@fontsource/inter/400-italic.css'
import './styles.css'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './App'
import { installScrollEdgeHiding } from './lib/scroll-edges'

// Chrome follows the active profile's UI language at runtime; this is the
// boot language, derived from the OS locale so the first paint matches.
document.documentElement.lang = i18n.language
installScrollEdgeHiding(window)

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>
)
