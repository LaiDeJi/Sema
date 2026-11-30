import type { RunKind } from './run-notices'
import type { SurfaceId } from './shell'

export interface CleanCheckInput {
  kind: RunKind
  status: string
  /** A successful settle carries 0 for a real, clean check. */
  issueCount: number | null
  /** Reusing a saved report is not a fresh check and stays silent. */
  reused: boolean
  /** The run was seen live in this app session before it settled. */
  freshSettle: boolean
  runProfileId: string
  foreground: { surface: SurfaceId; profileId: string }
}

/**
 * The congratulations overlay is only for a fresh correctness run that found
 * nothing, while Writing is in the foreground for the same profile. Reused
 * reports, rehydrated/reopened results, improvements, and off-screen settles
 * never trigger it; an off-screen settle keeps the ordinary completion notice.
 */
export function cleanCheckDue(input: CleanCheckInput): boolean {
  return (
    input.freshSettle &&
    input.kind === 'feedback' &&
    (input.status === 'settled' || input.status === 'settled-empty') &&
    input.issueCount === 0 &&
    !input.reused &&
    input.foreground.surface === 'writing' &&
    input.foreground.profileId === input.runProfileId
  )
}
