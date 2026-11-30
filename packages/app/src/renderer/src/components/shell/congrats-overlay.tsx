import { useEffect, type CSSProperties, type JSX } from 'react'
import { useTranslation } from 'react-i18next'

/** How long the fixed overlay stays before it removes itself. */
export const CONGRATS_DURATION_MS = 3000

interface Particle {
  x: number
  drift: number
  delay: number
  spin: number
  grey: boolean
}

/** Decorative ink and grey pieces; green and red stay meaningful elsewhere. */
const PARTICLES: readonly Particle[] = [
  { x: 8, drift: -22, delay: 0, spin: 190, grey: false },
  { x: 16, drift: 14, delay: 120, spin: -140, grey: true },
  { x: 24, drift: -12, delay: 60, spin: 220, grey: false },
  { x: 33, drift: 20, delay: 240, spin: -180, grey: true },
  { x: 41, drift: -18, delay: 30, spin: 150, grey: false },
  { x: 49, drift: 8, delay: 180, spin: -210, grey: true },
  { x: 57, drift: -10, delay: 90, spin: 170, grey: false },
  { x: 65, drift: 22, delay: 300, spin: -160, grey: true },
  { x: 73, drift: -20, delay: 150, spin: 200, grey: false },
  { x: 81, drift: 12, delay: 210, spin: -190, grey: true },
  { x: 88, drift: -14, delay: 45, spin: 160, grey: false },
  { x: 94, drift: 18, delay: 270, spin: -220, grey: true }
]

/**
 * A clean correctness check in foreground Writing: a fixed, click-through
 * card that removes itself after three seconds. Under prefers-reduced-motion
 * the card stays and the confetti does not render.
 */
export function CongratsOverlay({ onDone }: { onDone: () => void }): JSX.Element {
  const { t } = useTranslation()

  useEffect(() => {
    const timer = window.setTimeout(onDone, CONGRATS_DURATION_MS)
    return () => window.clearTimeout(timer)
  }, [onDone])

  return (
    <div
      data-congrats-overlay=""
      role="status"
      aria-live="polite"
      className="pointer-events-none fixed inset-0 z-[70] flex items-center justify-center px-6"
    >
      <div className="relative">
        <div aria-hidden="true" className="congrats-burst absolute inset-x-0 -top-4 h-28">
          {PARTICLES.map((particle, index) => (
            <span
              key={index}
              className="congrats-particle"
              data-tone={particle.grey ? 'grey' : undefined}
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
        <div className="rounded-token border border-line-strong bg-card px-7 py-5 text-center shadow-[var(--shadow-panel)]">
          <p className="text-[17px] font-medium text-ink">{t('feedback.noIssues')}</p>
          <p className="mt-1 text-caption leading-[1.7] text-ink-2">
            {t('feedback.cleanCheckLine')}
          </p>
        </div>
      </div>
    </div>
  )
}
