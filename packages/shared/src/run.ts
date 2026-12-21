import { z } from 'zod'
import { ReviewModeSchema } from './feedback'

/**
 * The run model shared by every user-facing LLM call
 * (docs/design/llm-call-states.md).
 *
 * A run is one user-initiated call over an immutable snapshot. It is either
 * running or settled into exactly one outcome: content, empty, cancelled, or
 * failed. The renderer only ever sees this envelope: there is deliberately no
 * field for a key, prompt, request body, or raw provider message.
 */
export const RUN_STATUSES = [
  'idle',
  'running',
  'settled',
  'settled-empty',
  'cancelled',
  'failed'
] as const
export type RunStatus = (typeof RUN_STATUSES)[number]

export const RUN_FAILURE_KINDS = [
  'network',
  'auth',
  'rate',
  'server',
  'model',
  'timeout',
  'invalid',
  'rejected'
] as const
export type RunFailureKind = (typeof RUN_FAILURE_KINDS)[number]

/** Why a timeout fired; the user copy differs even though the kind does not. */
export const RUN_TIMEOUT_REASONS = ['zero-bytes', 'hard-cap'] as const
export type RunTimeoutReason = (typeof RUN_TIMEOUT_REASONS)[number]

/** True only for a live run; cancel is a no-op for every other status. */
export const RUN_SETTLED_STATUSES = ['settled', 'settled-empty', 'cancelled', 'failed'] as const

/**
 * Every terminal status across the run frame and the drill variants. Main and
 * renderer share this so an activity registry and an off-surface notice cannot
 * disagree about what ended a run. Cancellation is terminal here, but the
 * notice layer filters it out explicitly.
 */
export const RUN_TERMINAL_STATUSES = [
  ...RUN_SETTLED_STATUSES,
  'empty',
  'ready',
  'unchanged',
  'judged',
  'noted',
  'unavailable'
] as const

export function isRunLive(status: RunStatus): boolean {
  return status === 'running'
}

export function isRunTerminalStatus(status: string): boolean {
  return (RUN_TERMINAL_STATUSES as readonly string[]).includes(status)
}

/** At 20 s the inspector adds the quiet "taking longer" line. */
export const RUN_SLOW_MS = 20_000
/** 45 s with zero response bytes is the timeout failure. */
export const RUN_ZERO_BYTES_MS = 45_000
/** Absolute cap for one feedback run. */
export const RUN_HARD_CAP_MS = 120_000

export const RunFailureKindSchema = z.enum(RUN_FAILURE_KINDS)

/**
 * Renderer-safe failure. `providerMessage`, HTTP headers, and the response body
 * stay in main's log; only what the copy needs crosses the bridge.
 */
export const RunFailureSchema = z
  .object({
    kind: RunFailureKindSchema,
    /** Network failures split into the local-server and remote-endpoint copy. */
    scope: z.enum(['local', 'remote']).optional(),
    /** The HTTP status when the failure came from a response, e.g. 401. */
    httpStatus: z.number().int().min(100).max(599).optional(),
    /** From `Retry-After`, when the endpoint named a wait. */
    retryAfterSeconds: z.number().int().positive().optional(),
    /** `timeout` only: no bytes at all, or the absolute cap while bytes flowed. */
    timeoutReason: z.enum(RUN_TIMEOUT_REASONS).optional()
  })
  .strict()
export type RunFailure = z.infer<typeof RunFailureSchema>

export const RunStateSchema = z
  .object({
    runId: z.string().min(1),
    profileId: z.string().min(1),
    documentId: z.string().min(1),
    /** Absent on runs started before the two-mode studio: correctness. */
    mode: ReviewModeSchema.optional(),
    /** True when correctness reused the saved report and made no model call. */
    reused: z.boolean().optional(),
    status: z.enum(RUN_STATUSES),
    /** Live count from partial structured output; never partial cards. */
    issuesReceived: z.number().int().nonnegative(),
    elapsedMs: z.number().int().nonnegative(),
    /** True once the run passed RUN_SLOW_MS. */
    slow: z.boolean(),
    failure: RunFailureSchema.nullable(),
    /** Set by a successful settle; addresses the immutable version. */
    documentVersionId: z.string().min(1).nullable(),
    /** Set by a successful settle; 0 is a real, successful result. */
    issueCount: z.number().int().nonnegative().nullable(),
    /**
     * Set by a successful settle: how many `issue` events this run appended.
     * An unchanged re-run reports its issues but files none, so this can be 0
     * while `issueCount` is not.
     */
    filedIssueCount: z.number().int().nonnegative().nullable()
  })
  .strict()
export type RunState = z.infer<typeof RunStateSchema>

export type RunFailureAction = 'retry' | 'check-connection'

/** `检查连接` goes first for the kinds Settings can repair. */
export function failureActions(kind: RunFailureKind): RunFailureAction[] {
  if (kind === 'auth' || kind === 'model' || kind === 'rejected') {
    return ['check-connection', 'retry']
  }
  return ['retry']
}

export interface FailureCopy {
  headline: string
  sentence: string
}

const COPY_ZH: Record<RunFailureKind, FailureCopy> = {
  network: {
    headline: '连不上这个端点',
    sentence: '检查网络，或确认服务地址没有改。'
  },
  auth: {
    headline: '密钥被拒绝（401）',
    sentence: '这个服务不接受当前密钥。去设置里更新密钥，回来重试。'
  },
  rate: {
    headline: '请求太频繁（429）',
    sentence: '服务限制了每分钟次数。稍等一会儿再重试。'
  },
  server: {
    headline: '服务出错（5xx）',
    sentence: '提供商暂时出错。稍等一下再重试。'
  },
  model: {
    headline: '模型不可用（404）',
    sentence: '当前模型 ID 不在这个服务上。去设置里换一个模型。'
  },
  timeout: {
    headline: '模型没有回应',
    sentence: '45 秒内没有收到任何内容。服务或网络可能卡住了。'
  },
  invalid: {
    headline: '反馈内容不可用',
    sentence: '模型这次没有给出可用的点评。重试；如果反复出现，换一个模型。'
  },
  rejected: {
    headline: '请求被拒绝',
    sentence: '端点拒绝了这个请求，问题不在模型的回答。检查连接，确认服务地址和请求设置。'
  }
}

const COPY_EN: Record<RunFailureKind, FailureCopy> = {
  network: {
    headline: 'Endpoint unreachable',
    sentence: 'Check your network, or confirm the service address.'
  },
  auth: {
    headline: 'Key rejected (401)',
    sentence: 'This service rejected the key. Update it in Settings, then retry.'
  },
  rate: {
    headline: 'Rate limited (429)',
    sentence: 'The service limits requests per minute. Wait a moment and retry.'
  },
  server: {
    headline: 'Server error (5xx)',
    sentence: 'The provider hit a temporary error. Wait a moment and retry.'
  },
  model: {
    headline: 'Model unavailable (404)',
    sentence: 'This model ID is not on the service. Pick another in Settings.'
  },
  timeout: {
    headline: 'No response',
    sentence: 'Nothing arrived within 45 seconds. The service or network may be stuck.'
  },
  invalid: {
    headline: 'Unusable feedback',
    sentence:
      'The model did not return usable feedback. Retry; switch models if it keeps happening.'
  },
  rejected: {
    headline: 'Request rejected',
    sentence:
      'The endpoint rejected this request; the model never produced an answer. Check the connection and the service settings.'
  }
}

const LOCAL_NETWORK_COPY_ZH: FailureCopy = {
  headline: '连不上本地服务',
  sentence: '确认 Ollama 或 LM Studio 已经启动，再重试。'
}

const LOCAL_NETWORK_COPY_EN: FailureCopy = {
  headline: 'Local server unreachable',
  sentence: 'Make sure Ollama or LM Studio is running, then retry.'
}

const HARD_CAP_COPY_ZH: FailureCopy = {
  headline: '模型没有答完',
  sentence: '模型一直在输出，但 120 秒内没有答完。重试一次。'
}

const HARD_CAP_COPY_EN: FailureCopy = {
  headline: 'No finished response',
  sentence: 'The model kept responding but did not finish within 120 seconds. Retry.'
}

/**
 * Chrome copy follows the profile's UI language. Only the shipped Simplified
 * bundle counts as Chinese; Traditional Chinese and every other tag fall back
 * to English, matching the renderer's copy resolution.
 */
export function isChineseUiLanguage(language: string): boolean {
  const tag = language.trim().toLowerCase()
  return (
    tag === 'zh-cn' || tag.startsWith('zh-cn-') || tag === 'zh-hans' || tag.startsWith('zh-hans-')
  )
}

export function failureCopy(
  failure: Pick<
    RunFailure,
    'kind' | 'scope' | 'retryAfterSeconds' | 'httpStatus' | 'timeoutReason'
  >,
  uiLanguage: string
): FailureCopy {
  const chinese = isChineseUiLanguage(uiLanguage)

  if (failure.kind === 'network' && failure.scope === 'local') {
    return chinese ? LOCAL_NETWORK_COPY_ZH : LOCAL_NETWORK_COPY_EN
  }

  if (failure.kind === 'timeout' && failure.timeoutReason === 'hard-cap') {
    return chinese ? HARD_CAP_COPY_ZH : HARD_CAP_COPY_EN
  }

  const copy = { ...(chinese ? COPY_ZH[failure.kind] : COPY_EN[failure.kind]) }
  if (failure.kind === 'rate' && failure.retryAfterSeconds !== undefined) {
    copy.sentence = chinese
      ? `服务限制了每分钟次数。等 ${failure.retryAfterSeconds} 秒再重试。`
      : `The service limits requests per minute. Wait ${failure.retryAfterSeconds} seconds and retry.`
  }
  if (failure.kind === 'rejected' && failure.httpStatus !== undefined) {
    copy.headline = chinese
      ? `请求被拒绝（${failure.httpStatus}）`
      : `Request rejected (${failure.httpStatus})`
  }
  return copy
}
