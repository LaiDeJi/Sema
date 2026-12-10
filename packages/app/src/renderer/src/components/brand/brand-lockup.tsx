import type { JSX } from 'react'
import semaHorizontal from '../../assets/brand/sema-horizontal.svg'
import semaSymbol from '../../assets/brand/sema-symbol.svg'
import { cn } from '../../lib/utils'

export interface BrandLockupProps {
  /** The symbol alone, for the collapsed rail. */
  symbolOnly?: boolean
  className?: string
}

/** The Sema mark: the horizontal lockup, or the symbol in the collapsed rail. */
export function BrandLockup({ symbolOnly = false, className }: BrandLockupProps): JSX.Element {
  return (
    <img
      src={symbolOnly ? semaSymbol : semaHorizontal}
      alt="Sema"
      draggable={false}
      translate="no"
      className={cn(
        'brand-lockup block shrink-0 select-none',
        symbolOnly ? 'h-7 w-7' : 'h-auto w-24',
        className
      )}
    />
  )
}
