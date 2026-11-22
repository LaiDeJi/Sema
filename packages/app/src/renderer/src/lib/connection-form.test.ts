import { describe, expect, it } from 'vitest'
import type { ConnectionView } from '@sema/shared'
import {
  clearAdvancedDraft,
  emptyAdvancedDraft,
  advancedDraftFromConnection,
  advancedDraftHasData,
  advancedDraftMatchesConnection,
  parseAdvancedDraft
} from './connection-form'

const connection: ConnectionView = {
  name: 'DeepSeek',
  baseUrl: 'https://api.deepseek.com/v1',
  resolvedBaseUrl: null,
  modelId: 'deepseek-chat',
  verifiedAt: null,
  headers: { 'X-Tenant': 'sema' },
  requestBody: { temperature: 0.2 },
  providerOptions: { reasoningEffort: 'low' },
  quirks: 'json-object',
  verified: false,
  requiresKey: true,
  hasKey: true
}

describe('advanced connection draft', () => {
  it('starts empty', () => {
    const draft = emptyAdvancedDraft()
    expect(draft.headers).toEqual([])
    expect(draft.requestBody).toBe('')
    expect(draft.providerOptions).toBe('')
    expect(draft.quirks).toBe('default')
    expect(advancedDraftHasData(draft)).toBe(false)
  })

  it('prefills from a saved record and round-trips through the parser', () => {
    const draft = advancedDraftFromConnection(connection)
    expect(draft.headers).toMatchObject([{ name: 'X-Tenant', value: 'sema' }])
    expect(draft.quirks).toBe('json-object')

    expect(parseAdvancedDraft(draft)).toEqual({
      ok: true,
      value: {
        headers: { 'X-Tenant': 'sema' },
        requestBody: { temperature: 0.2 },
        providerOptions: { reasoningEffort: 'low' },
        quirks: 'json-object'
      }
    })
  })

  it('drops empty rows and blank JSON, and omits an explicit default quirk', () => {
    const draft = {
      ...emptyAdvancedDraft(),
      headers: [
        { id: 'a', name: '  ', value: '  ' },
        { id: 'b', name: ' X-Tenant ', value: 'sema' }
      ],
      quirks: 'default' as const
    }

    expect(parseAdvancedDraft(draft)).toEqual({
      ok: true,
      value: { headers: { 'X-Tenant': 'sema' } }
    })
  })

  it('rejects invalid JSON and names the field that owns it', () => {
    expect(parseAdvancedDraft({ ...emptyAdvancedDraft(), requestBody: '{"temperature":' })).toEqual(
      {
        ok: false,
        error: { field: 'requestBody', kind: 'json' }
      }
    )
    expect(parseAdvancedDraft({ ...emptyAdvancedDraft(), providerOptions: '[1,2]' })).toEqual({
      ok: false,
      error: { field: 'providerOptions', kind: 'json' }
    })
  })

  it('rejects a reserved request-body key', () => {
    expect(
      parseAdvancedDraft({
        ...emptyAdvancedDraft(),
        requestBody: '{"temperature":0.2,"messages":[]}'
      })
    ).toEqual({
      ok: false,
      error: { field: 'requestBody', kind: 'reserved', key: 'messages' }
    })
  })

  it('reports the first bad header row, case-insensitive duplicates included', () => {
    expect(
      parseAdvancedDraft({
        ...emptyAdvancedDraft(),
        headers: [
          { id: 'a', name: 'X-Tenant', value: 'sema' },
          { id: 'b', name: 'Bad Name', value: 'x' }
        ]
      })
    ).toEqual({
      ok: false,
      error: { field: 'headers', index: 1, kind: 'name', name: 'Bad Name' }
    })

    expect(
      parseAdvancedDraft({
        ...emptyAdvancedDraft(),
        headers: [
          { id: 'a', name: 'X-Tenant', value: 'sema' },
          { id: 'b', name: 'x-tenant', value: 'again' }
        ]
      })
    ).toEqual({
      ok: false,
      error: { field: 'headers', index: 1, kind: 'duplicate', name: 'x-tenant' }
    })
  })

  it('points an owned header at the API-key field', () => {
    expect(
      parseAdvancedDraft({
        ...emptyAdvancedDraft(),
        headers: [{ id: 'a', name: 'Authorization', value: 'Bearer nope' }]
      })
    ).toEqual({
      ok: false,
      error: { field: 'headers', index: 0, kind: 'protected', name: 'Authorization' }
    })
  })

  it('detects real data, including only a non-default quirk', () => {
    expect(advancedDraftHasData({ ...emptyAdvancedDraft(), quirks: 'json-object' })).toBe(true)
    expect(advancedDraftHasData({ ...emptyAdvancedDraft(), requestBody: '  ' })).toBe(false)
  })

  it('compares parsed data to the saved record without depending on formatting or key order', () => {
    const draft = advancedDraftFromConnection(connection)
    expect(advancedDraftMatchesConnection(draft, connection)).toBe(true)

    const reformatted = {
      ...draft,
      requestBody: '{\n  "temperature": 0.2\n}'
    }
    expect(advancedDraftMatchesConnection(reformatted, connection)).toBe(true)

    expect(
      advancedDraftMatchesConnection(
        { ...draft, providerOptions: '{"reasoningEffort":"high"}' },
        connection
      )
    ).toBe(false)
    expect(advancedDraftMatchesConnection(draft, null)).toBe(false)
    expect(advancedDraftMatchesConnection({ ...draft, requestBody: '{oops}' }, connection)).toBe(
      false
    )
  })

  it('clears all four fields', () => {
    const cleared = clearAdvancedDraft()
    expect(cleared).toEqual({ ...emptyAdvancedDraft(), headers: [] })
  })
})
