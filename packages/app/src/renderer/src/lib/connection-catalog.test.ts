// @vitest-environment happy-dom
import type { ConnectionCatalogRequest } from '@sema/shared'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { requestConnectionCatalog } from './connection-catalog'

afterEach(() => {
  delete (window as unknown as { sema?: unknown }).sema
})

// Partial SemaApi stub: the wrapper only reads connection.ensureCatalog.
function stubEnsureCatalog(impl: (request?: ConnectionCatalogRequest) => Promise<unknown>) {
  const ensureCatalog = vi.fn(impl)
  Object.defineProperty(window, 'sema', {
    configurable: true,
    value: { connection: { ensureCatalog } }
  })
  return ensureCatalog
}

describe('requestConnectionCatalog in-flight sharing', () => {
  it('shares one probe across concurrent lazy and forced callers', async () => {
    let resolveProbe: (value: unknown) => void = () => {}
    const ensureCatalog = stubEnsureCatalog(
      () =>
        new Promise<unknown>((resolve) => {
          resolveProbe = resolve
        })
    )

    const lazy = requestConnectionCatalog()
    const forced = requestConnectionCatalog({ force: true })

    expect(ensureCatalog).toHaveBeenCalledTimes(1)
    expect(ensureCatalog).toHaveBeenCalledWith(undefined)

    resolveProbe(null)
    await expect(lazy).resolves.toBeNull()
    await expect(forced).resolves.toBeNull()

    const next = requestConnectionCatalog({ force: true })
    expect(ensureCatalog).toHaveBeenCalledTimes(2)
    resolveProbe(null)
    await expect(next).resolves.toBeNull()
  })

  it('propagates a rejection to every shared caller and clears for a retry', async () => {
    let call = 0
    const ensureCatalog = stubEnsureCatalog(() => {
      call += 1
      return call === 1 ? Promise.reject(new Error('unreachable')) : Promise.resolve(null)
    })

    const first = requestConnectionCatalog({ force: true })
    const second = requestConnectionCatalog()

    await expect(first).rejects.toThrow('unreachable')
    await expect(second).rejects.toThrow('unreachable')
    expect(ensureCatalog).toHaveBeenCalledTimes(1)

    await expect(requestConnectionCatalog()).resolves.toBeNull()
    expect(ensureCatalog).toHaveBeenCalledTimes(2)
  })
})
