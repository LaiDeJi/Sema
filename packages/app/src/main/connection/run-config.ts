import { reasoningEffortOf, type ConnectionRecord, type ReasoningEffort } from '@sema/shared'

export interface ConnectionRunConfiguration {
  modelId: string
  /** The app-wide effort, read from `providerOptions.reasoningEffort`. */
  effort?: ReasoningEffort
  providerOptions?: Record<string, unknown>
}

/**
 * One app-wide run configuration for every surface and every profile. Main
 * reads the saved connection at run start, so a draft saved before a Settings
 * change still uses the current model and effort on its next run. An in-flight
 * run keeps the snapshot it started with.
 */
export function connectionRunConfiguration(
  connection: Pick<ConnectionRecord, 'modelId' | 'providerOptions'>
): ConnectionRunConfiguration {
  const providerOptions = connection.providerOptions
  const effort = reasoningEffortOf(providerOptions)
  return {
    modelId: connection.modelId,
    ...(effort !== undefined ? { effort } : {}),
    ...(providerOptions !== undefined ? { providerOptions } : {})
  }
}
