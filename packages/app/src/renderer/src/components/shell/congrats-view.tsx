import { useEffect, type CSSProperties, type JSX } from 'react'
import { useTranslation } from 'react-i18next'

/** How long the view stays before it dismisses itself. */
export const CONGRATS_DURATION_MS = 3000

interface Particle {
  x: number
  drift: number
  delay: number
  spin: number
  tone: 'ink' | 'grey'
}

/** Decorative ink and grey pieces; green and red stay meaningful elsewhere. */
const PARTICLES: readonly Particle[] = [
  { x: 3, drift: -22, delay: 0, spin: 190, tone: 'ink' },
  { x: 11, drift: 14, delay: 120, spin: -140, tone: 'grey' },
  { x: 19, drift: -12, delay: 60, spin: 220, tone: 'ink' },
  { x: 27, drift: 20, delay: 240, spin: -180, tone: 'grey' },
  { x: 35, drift: -18, delay: 30, spin: 150, tone: 'ink' },
  { x: 43, drift: 8, delay: 180, spin: -210, tone: 'grey' },
  { x: 57, drift: -10, delay: 90, spin: 170, tone: 'ink' },
  { x: 65, drift: 22, delay: 300, spin: -160, tone: 'grey' },
  { x: 73, drift: -20, delay: 150, spin: 200, tone: 'ink' },
  { x: 81, drift: 12, delay: 210, spin: -190, tone: 'grey' },
  { x: 89, drift: -14, delay: 45, spin: 160, tone: 'ink' },
  { x: 97, drift: 18, delay: 270, spin: -220, tone: 'grey' }
]

/**
 * A clean correctness check in foreground Writing: an opaque view over the
 * studio workspace below the top bar. It dismisses itself after three seconds,
 * on a click, or on Escape. Under prefers-reduced-motion the message stays and
 * the confetti does not render.
 */
export function CongratsView({ onDone }: { onDone: () => void }): JSX.Element {
  const { t } = useTranslation()

  useEffect(() => {
    const timer = window.setTimeout(onDone, CONGRATS_DURATION_MS)
    return () => window.clearTimeout(timer)
  }, [onDone])

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') onDone()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [onDone])

  return (
    <div
      data-congrats-view=""
      role="status"
      aria-live="polite"
      className="absolute inset-0 z-[60] flex items-center justify-center overflow-hidden bg-desk px-6"
      onClick={onDone}
    >
      <div aria-hidden="true" className="congrats-burst absolute inset-x-0 top-[18%] bottom-0">
        {PARTICLES.map((particle, index) => (
          <span
            key={index}
            className="congrats-particle"
            data-tone={particle.tone}
            style={
              {
                '--congrats-x': `${particle.x}%`,
                '--congrats-delay': `${particle.delay}ms`,
                '--congrats-drift': `${particle.drift}px`,
                '--congrats-spin': `${particle.spin}deg`
              } as CSSProperties
            }
          />
        ))}
      </div>
      <div className="relative rounded-token border border-line-strong bg-card px-9 py-6 text-center shadow-[var(--shadow-panel)]">
        <p className="text-section font-medium text-ink">{t('feedback.noIssues')}</p>
        <p className="mt-1 text-caption leading-[1.7] text-ink-2">{t('feedback.cleanCheckLine')}</p>
      </div>
    </div>
  )
}
