import { describe, expect, it } from 'vitest'
import {
  RUN_HARD_CAP_MS,
  RUN_SLOW_MS,
  RUN_ZERO_BYTES_MS,
  RunFailureSchema,
  RunStateSchema,
  failureActions,
  failureCopy,
  isRunTerminalStatus
} from './run'

const runningState = {
  runId: 'run-1',
  profileId: 'p1',
  documentId: 'd1',
  status: 'running' as const,
  issuesReceived: 2,
  elapsedMs: 1200,
  slow: false,
  failure: null,
  documentVersionId: null,
  issueCount: null,
  filedIssueCount: null
}

describe('run state envelope', () => {
  it('parses a running state with no report or failure', () => {
    expect(RunStateSchema.parse(runningState)).toEqual(runningState)
  })

  it('accepts every settled and failure status', () => {
    for (const status of ['idle', 'settled', 'settled-empty', 'cancelled', 'failed'] as const) {
      expect(RunStateSchema.safeParse({ ...runningState, status }).success).toBe(true)
    }
  })

  it('shares one terminal vocabulary for main and renderer run tracking', () => {
    for (const status of [
      'settled',
      'settled-empty',
      'cancelled',
      'failed',
      'ready',
      'empty',
      'judged',
      'noted'
    ]) {
      expect(isRunTerminalStatus(status)).toBe(true)
    }
    for (const status of ['idle', 'running', 'settling', 'unknown']) {
      expect(isRunTerminalStatus(status)).toBe(false)
    }
  })

  it('has no field for a prompt, body, key, or raw provider message', () => {
    const parsed = RunStateSchema.parse({
      ...runningState,
      status: 'failed',
      failure: { kind: 'auth', httpStatus: 401 }
    })

    // Strict schemas reject these keys outright, so a raw provider message
    // cannot be smuggled onto a renderer state even by accident.
    expect(
      RunStateSchema.safeParse({
        ...parsed,
        providerMessage: 'raw provider text',
        prompt: 'the document',
        apiKey: 'sk-secret'
      }).success
    ).toBe(false)
    expect(RunStateSchema.shape).not.toHaveProperty('providerMessage')
    expect(RunStateSchema.shape).not.toHaveProperty('prompt')
    expect(RunStateSchema.shape).not.toHaveProperty('apiKey')
    expect(JSON.stringify(parsed)).not.toContain('raw provider text')
  })

  it('rejects a failure envelope that carries an unknown kind', () => {
    expect(RunFailureSchema.safeParse({ kind: 'quota' }).success).toBe(false)
  })

  it('keeps the settled thresholds the spec names', () => {
    expect(RUN_SLOW_MS).toBe(20_000)
    expect(RUN_ZERO_BYTES_MS).toBe(45_000)
    expect(RUN_HARD_CAP_MS).toBe(120_000)
  })
})

describe('failure copy', () => {
  it('uses the local network copy for a local endpoint', () => {
    expect(failureCopy({ kind: 'network', scope: 'local' }, 'zh-CN')).toEqual({
      headline: '连不上本地服务',
      sentence: '确认 Ollama 或 LM Studio 已经启动，再重试。'
    })
    expect(failureCopy({ kind: 'network', scope: 'local' }, 'en')).toEqual({
      headline: 'Local server unreachable',
      sentence: 'Make sure Ollama or LM Studio is running, then retry.'
    })
  })

  it('uses the remote network copy for a remote endpoint', () => {
    expect(failureCopy({ kind: 'network', scope: 'remote' }, 'zh-CN').headline).toBe(
      '连不上这个端点'
    )
    expect(failureCopy({ kind: 'network', scope: 'remote' }, 'en').headline).toBe(
      'Endpoint unreachable'
    )
  })

  it('renders the settled zh and en copy for every kind', () => {
    const zh = {
      auth: ['密钥被拒绝（401）', '这个服务不接受当前密钥。去设置里更新密钥，回来重试。'],
      server: ['服务出错（5xx）', '提供商暂时出错。稍等一下再重试。'],
      model: ['模型不可用（404）', '当前模型 ID 不在这个服务上。去设置里换一个模型。'],
      timeout: ['模型没有回应', '45 秒内没有收到任何内容。服务或网络可能卡住了。'],
      invalid: ['反馈内容不可用', '模型这次没有给出可用的点评。重试；如果反复出现，换一个模型。'],
      rejected: [
        '请求被拒绝',
        '端点拒绝了这个请求，问题不在模型的回答。检查连接，确认服务地址和请求设置。'
      ]
    } as const
    const en = {
      auth: [
        'Key rejected (401)',
        'This service rejected the key. Update it in Settings, then retry.'
      ],
      server: [
        'Server error (5xx)',
        'The provider hit a temporary error. Wait a moment and retry.'
      ],
      model: [
        'Model unavailable (404)',
        'This model ID is not on the service. Pick another in Settings.'
      ],
      timeout: [
        'No response',
        'Nothing arrived within 45 seconds. The service or network may be stuck.'
      ],
      invalid: [
        'Unusable feedback',
        'The model did not return usable feedback. Retry; switch models if it keeps happening.'
      ],
      rejected: [
        'Request rejected',
        'The endpoint rejected this request; the model never produced an answer. Check the connection and the service settings.'
      ]
    } as const

    for (const [kind, [headline, sentence]] of Object.entries(zh)) {
      expect(failureCopy({ kind: kind as keyof typeof zh }, 'zh-CN')).toEqual({
        headline,
        sentence
      })
    }
    for (const [kind, [headline, sentence]] of Object.entries(en)) {
      expect(failureCopy({ kind: kind as keyof typeof en }, 'en')).toEqual({ headline, sentence })
    }
  })

  it('names the hard cap when the model kept responding but never finished', () => {
    expect(failureCopy({ kind: 'timeout', timeoutReason: 'hard-cap' }, 'en')).toEqual({
      headline: 'No finished response',
      sentence: 'The model kept responding but did not finish within 120 seconds. Retry.'
    })
    expect(failureCopy({ kind: 'timeout', timeoutReason: 'hard-cap' }, 'zh-CN')).toEqual({
      headline: '模型没有答完',
      sentence: '模型一直在输出，但 120 秒内没有答完。重试一次。'
    })
  })

  it('puts the retry-after seconds into the rate sentence when they are known', () => {
    expect(failureCopy({ kind: 'rate', retryAfterSeconds: 30 }, 'zh-CN')).toEqual({
      headline: '请求太频繁（429）',
      sentence: '服务限制了每分钟次数。等 30 秒再重试。'
    })
    expect(failureCopy({ kind: 'rate', retryAfterSeconds: 30 }, 'en')).toEqual({
      headline: 'Rate limited (429)',
      sentence: 'The service limits requests per minute. Wait 30 seconds and retry.'
    })
    expect(failureCopy({ kind: 'rate' }, 'zh-CN').sentence).toBe(
      '服务限制了每分钟次数。稍等一会儿再重试。'
    )
  })

  it('puts the rejected status into the headline when the endpoint named one', () => {
    expect(failureCopy({ kind: 'rejected', httpStatus: 400 }, 'zh-CN')).toEqual({
      headline: '请求被拒绝（400）',
      sentence: '端点拒绝了这个请求，问题不在模型的回答。检查连接，确认服务地址和请求设置。'
    })
    expect(failureCopy({ kind: 'rejected', httpStatus: 422 }, 'en').headline).toBe(
      'Request rejected (422)'
    )
    expect(failureCopy({ kind: 'rejected' }, 'en').headline).toBe('Request rejected')
  })

  it('falls back to English for every UI language without shipped copy', () => {
    expect(failureCopy({ kind: 'auth' }, 'fr').headline).toBe('Key rejected (401)')
    expect(failureCopy({ kind: 'auth' }, 'zh-Hant').headline).toBe('Key rejected (401)')
  })
})

describe('failure actions', () => {
  it('offers 检查连接 for the settings-repair kinds', () => {
    expect(failureActions('auth')).toEqual(['check-connection', 'retry'])
    expect(failureActions('model')).toEqual(['check-connection', 'retry'])
    expect(failureActions('rejected')).toEqual(['check-connection', 'retry'])
  })

  it('offers only 重试 for a temporary failure', () => {
    for (const kind of ['network', 'rate', 'server', 'timeout', 'invalid'] as const) {
      expect(failureActions(kind)).toEqual(['retry'])
    }
  })
})
