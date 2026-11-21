import type { JSX } from 'react'
import type { DrillPipStatus } from '../../lib/drills'

export interface DrillPipsProps {
  statuses: readonly DrillPipStatus[]
  /** Recorded exercises, reported as the progressbar's value. */
  recorded: number
  label: string
  valueText: string
}

/** Black solved, red partial/off-target, hatched skipped, grey current, hairline future. */
const PIP_CLASS: Record<DrillPipStatus, string> = {
  solved: 'bg-ink',
  partial: 'bg-feedback',
  offTarget: 'bg-feedback',
  skipped: 'drill-pip-skipped border border-line-strong',
  current: 'bg-ink-3',
  future: 'border border-line bg-transparent'
}

export function DrillPips({ statuses, recorded, label, valueText }: DrillPipsProps): JSX.Element {
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={statuses.length}
      aria-valuenow={recorded}
      aria-valuetext={valueText}
      className="flex flex-wrap items-center gap-1"
    >
      {statuses.map((status, index) => (
        <span
          key={index}
          aria-hidden="true"
          data-drill-status={status}
          className={`h-1.5 w-[15px] rounded-full ${PIP_CLASS[status]}`}
        />
      ))}
    </div>
  )
}
