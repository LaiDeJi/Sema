import { describe, expect, it, vi } from 'vitest'
import { probeModels, type FetchLike, type FetchResponse } from './probe'

function response(status: number, body: unknown): FetchResponse {
  return { ok: status >= 200 && status < 300, status, json: () => Promise.resolve(body) }
}

function mockFetch(
  handler: (url: string, init: Parameters<FetchLike>[1]) => FetchResponse | Promise<FetchResponse>
) {
  return vi.fn<FetchLike>((url, init) => Promise.resolve().then(() => handler(url, init)))
}

describe('models probe', () => {
  it('gets {base}/models with the bearer key and returns the model ids', async () => {
    const fetch = mockFetch(() => response(200, { data: [{ id: 'deepseek-chat' }] }))

    const result = await probeModels(
      { baseUrl: 'https://api.deepseek.com/v1', apiKey: 'sk-test' },
      { fetch }
    )

    expect(result).toEqual({
      kind: 'ok',
      models: ['deepseek-chat'],
      resolvedBaseUrl: null
    })
    expect(fetch).toHaveBeenCalledTimes(1)
    expect(fetch.mock.calls[0]?.[0]).toBe('https://api.deepseek.com/v1/models')
    expect(fetch.mock.calls[0]?.[1].headers).toMatchObject({
      Authorization: 'Bearer sk-test'
    })
  })

  it('retries the other /v1 form once on 404 and keeps the resolved endpoint', async () => {
    const fetch = mockFetch((url) =>
      url === 'https://api.deepseek.com/models'
        ? response(404, { error: 'not found' })
        : response(200, { data: [{ id: 'deepseek-chat' }, { id: 'deepseek-reasoner' }] })
    )

    const result = await probeModels({ baseUrl: 'https://api.deepseek.com' }, { fetch })

    expect(result).toEqual({
      kind: 'ok',
      models: ['deepseek-chat', 'deepseek-reasoner'],
      resolvedBaseUrl: 'https://api.deepseek.com/v1'
    })
    expect(fetch.mock.calls.map(([url]) => url)).toEqual([
      'https://api.deepseek.com/models',
      'https://api.deepseek.com/v1/models'
    ])
  })

  it('strips a terminal /v1 when the root serves /models', async () => {
    const fetch = mockFetch((url) =>
      url === 'https://api.example.com/v1/models'
        ? response(404, { error: 'not found' })
        : response(200, { data: [{ id: 'mock-chat' }] })
    )

    const result = await probeModels(
      { baseUrl: 'https://api.example.com/v1', apiKey: 'sk-test' },
      { fetch }
    )

    expect(result).toEqual({
      kind: 'ok',
      models: ['mock-chat'],
      resolvedBaseUrl: 'https://api.example.com'
    })
    expect(fetch.mock.calls.map(([url]) => url)).toEqual([
      'https://api.example.com/v1/models',
      'https://api.example.com/models'
    ])
  })

  it('keeps query parameters after /models and on the alternate', async () => {
    const fetch = mockFetch((url) =>
      url === 'https://api.example.com/models?api-version=2026-01-01'
        ? response(404, {})
        : response(200, { data: [{ id: 'query-chat' }] })
    )

    const result = await probeModels(
      { baseUrl: 'https://api.example.com?api-version=2026-01-01', apiKey: 'sk-test' },
      { fetch }
    )

    expect(result).toEqual({
      kind: 'ok',
      models: ['query-chat'],
      resolvedBaseUrl: 'https://api.example.com/v1?api-version=2026-01-01'
    })
    expect(fetch.mock.calls.map(([url]) => url)).toEqual([
      'https://api.example.com/models?api-version=2026-01-01',
      'https://api.example.com/v1/models?api-version=2026-01-01'
    ])
  })

  it('sends preset-required headers on the probe and alternate', async () => {
    const fetch = mockFetch((url) =>
      url === 'https://opencode.ai/inference/go/openai/v1/models'
        ? response(404, {})
        : response(200, { data: [{ id: 'kimi-k3' }] })
    )

    await probeModels(
      { baseUrl: 'https://opencode.ai/inference/go/openai/v1', apiKey: 'oc_sk-test' },
      { fetch, runSessionId: 'probe-session' }
    )

    expect(fetch.mock.calls.map(([url]) => url)).toEqual([
      'https://opencode.ai/inference/go/openai/v1/models',
      'https://opencode.ai/inference/go/openai/models'
    ])
    for (const [, init] of fetch.mock.calls) {
      expect(init.headers).toMatchObject({
        Authorization: 'Bearer oc_sk-test',
        'x-opencode-session': 'probe-session'
      })
    }
  })

  it('lets a user header override a preset-required header', async () => {
    const fetch = mockFetch(() => response(200, { data: [{ id: 'kimi-k3' }] }))

    await probeModels(
      {
        baseUrl: 'https://opencode.ai/inference/go/openai/v1',
        apiKey: 'oc_sk-test',
        headers: { 'X-OpenCode-Session': 'mine' }
      },
      { fetch, runSessionId: 'probe-session' }
    )

    expect(fetch.mock.calls[0]?.[1].headers).toMatchObject({
      'X-OpenCode-Session': 'mine'
    })
    expect(fetch.mock.calls[0]?.[1].headers).not.toHaveProperty('x-opencode-session')
  })

  it('maps 401 to auth without retrying', async () => {
    const fetch = mockFetch(() => response(401, { error: { message: 'bad key sk-secret' } }))
    let providerMessage: string | null = null

    await expect(
      probeModels(
        { baseUrl: 'https://api.example.com/v1', apiKey: 'sk-bad' },
        { fetch, onProviderMessage: (message) => (providerMessage = message) }
      )
    ).resolves.toEqual({ kind: 'auth', status: 401 })
    expect(fetch).toHaveBeenCalledTimes(1)
    expect(providerMessage).toBe('bad key sk-secret')
  })

  it('maps a network failure to unreachable', async () => {
    const fetch = mockFetch(() => {
      throw new Error('ECONNREFUSED')
    })

    await expect(probeModels({ baseUrl: 'http://localhost:11434/v1' }, { fetch })).resolves.toEqual(
      { kind: 'unreachable' }
    )
  })

  it('reports an empty model list', async () => {
    const fetch = mockFetch(() => response(200, { data: [] }))

    await expect(
      probeModels({ baseUrl: 'https://api.example.com/v1', apiKey: 'sk-test' }, { fetch })
    ).resolves.toEqual({ kind: 'empty', resolvedBaseUrl: null })
  })

  it('times out an endpoint that never answers', async () => {
    const fetch = mockFetch(
      (_url, init) =>
        new Promise<FetchResponse>((_resolve, reject) => {
          init.signal.addEventListener('abort', () => reject(new Error('aborted')))
        })
    )

    await expect(
      probeModels({ baseUrl: 'http://localhost:11434/v1' }, { fetch, timeoutMs: 20 })
    ).resolves.toEqual({ kind: 'timeout' })
  })

  it('rejects an invalid base URL before fetching', async () => {
    const fetch = mockFetch(() => response(200, { data: [] }))

    await expect(
      probeModels({ baseUrl: 'https://api.example.com/v1/models', apiKey: 'sk-test' }, { fetch })
    ).resolves.toEqual({ kind: 'invalid-url', reason: 'path' })
    expect(fetch).not.toHaveBeenCalled()
  })

  it('runs keyless against a local origin', async () => {
    const fetch = mockFetch(() => response(200, { data: [{ id: 'llama3.2:3b' }] }))

    await probeModels({ baseUrl: 'http://127.0.0.1:11434/v1' }, { fetch })

    expect(fetch.mock.calls[0]?.[1].headers).not.toHaveProperty('Authorization')
  })

  it('returns OpenRouter-style reasoning.supported_efforts per model', async () => {
    const fetch = mockFetch(() =>
      response(200, {
        data: [
          {
            id: 'openai/gpt-5',
            reasoning: { supported_efforts: ['low', 'medium', 'high'], default_effort: 'medium' }
          },
          { id: 'deepseek/deepseek-chat', reasoning: null },
          { id: 'x-ai/grok-4.5', supported_efforts: ['none', 'low', 'high'] }
        ]
      })
    )

    const result = await probeModels(
      { baseUrl: 'https://openrouter.ai/api/v1', apiKey: 'sk-test' },
      { fetch }
    )

    expect(result).toEqual({
      kind: 'ok',
      models: ['openai/gpt-5', 'deepseek/deepseek-chat', 'x-ai/grok-4.5'],
      resolvedBaseUrl: null,
      efforts: {
        'openai/gpt-5': ['low', 'medium', 'high'],
        'x-ai/grok-4.5': ['none', 'low', 'high']
      }
    })
  })

  it('does not infer efforts from a boolean reasoning flag or a null list', async () => {
    const fetch = mockFetch(() =>
      response(200, {
        data: [
          { id: 'a', reasoning: true },
          { id: 'b', reasoning: { supported_efforts: null } },
          { id: 'c', reasoning: false }
        ]
      })
    )

    const result = await probeModels({ baseUrl: 'https://api.example.com/v1' }, { fetch })

    expect(result).toEqual({ kind: 'ok', models: ['a', 'b', 'c'], resolvedBaseUrl: null })
  })

  it('drops malformed and over-bound effort lists while keeping the models', async () => {
    const fetch = mockFetch(() =>
      response(200, {
        data: [
          { id: 'a', reasoning: { supported_efforts: ['low', 3] } },
          { id: 'b', supported_efforts: Array.from({ length: 20 }, (_, i) => `e${i}`) },
          { id: 'c', supported_efforts: ['default', 'high', 'high'] }
        ]
      })
    )

    const result = await probeModels({ baseUrl: 'https://api.example.com/v1' }, { fetch })

    expect(result).toEqual({
      kind: 'ok',
      models: ['a', 'b', 'c'],
      resolvedBaseUrl: null,
      efforts: { c: ['high'] }
    })
  })

  it('sends the saved extra headers on the direct and alternate probe', async () => {
    const fetch = mockFetch((url) =>
      url === 'https://api.example.com/models'
        ? response(404, {})
        : response(200, { data: [{ id: 'mock-chat' }] })
    )

    await probeModels(
      { baseUrl: 'https://api.example.com', apiKey: 'sk-test', headers: { 'X-Tenant': 'sema' } },
      { fetch }
    )

    expect(fetch.mock.calls).toHaveLength(2)
    for (const [, init] of fetch.mock.calls) {
      expect(init.headers).toMatchObject({ 'X-Tenant': 'sema' })
    }
  })
})
