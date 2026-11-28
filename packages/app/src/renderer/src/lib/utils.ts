import { clsx, type ClassValue } from 'clsx'
import { extendTailwindMerge } from 'tailwind-merge'

/**
 * Tailwind-merge does not know the named UI chrome sizes from `styles.css`
 * (`text-control`, `text-small-control`, …). Without this extension it reads
 * them as text colours, so `cn()` drops a button's font size or its
 * `text-accent-ink` and compact primary buttons turn invisible. Registering
 * the scale once fixes every component without per-component class edits.
 */
const twMerge = extendTailwindMerge({
  extend: {
    classGroups: {
      'font-size': [
        {
          text: ['micro', 'label', 'caption', 'small-control', 'control', 'body', 'section']
        }
      ]
    }
  }
})

export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs))
}
