import { Slot } from '@radix-ui/react-slot'
import { cva, type VariantProps } from 'class-variance-authority'
import type { ComponentProps, JSX } from 'react'
import { cn } from '../../lib/utils'

const buttonVariants = cva(
  'inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-token border text-control font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:pointer-events-none disabled:opacity-50',
  {
    variants: {
      variant: {
        default:
          'border-accent bg-accent text-accent-ink hover:border-accent-hover hover:bg-accent-hover',
        outline: 'border-line-strong bg-transparent text-ink hover:bg-hover',
        ghost: 'border-transparent bg-transparent text-ink hover:bg-hover'
      },
      size: {
        default: 'px-3.5 py-2',
        sm: 'px-3 py-1.5 text-small-control'
      }
    },
    defaultVariants: {
      variant: 'default',
      size: 'default'
    }
  }
)

function Button({
  className,
  variant,
  size,
  asChild = false,
  type,
  ...props
}: ComponentProps<'button'> &
  VariantProps<typeof buttonVariants> & { asChild?: boolean }): JSX.Element {
  const Comp = asChild ? Slot : 'button'
  // A native button defaults to type="button" so it cannot submit an enclosing
  // form by accident. asChild keeps the child's own semantics; only an explicit
  // type is forwarded there.
  const buttonType = asChild ? (type !== undefined ? { type } : {}) : { type: type ?? 'button' }
  return (
    <Comp className={cn(buttonVariants({ variant, size }), className)} {...buttonType} {...props} />
  )
}

export { Button, buttonVariants }
