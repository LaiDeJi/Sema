import type { SemaApi } from '@sema/shared'

declare global {
  interface Window {
    sema: SemaApi
  }
}

export {}
