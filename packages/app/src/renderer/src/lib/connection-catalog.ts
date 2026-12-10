import type { ConnectionCatalogRequest, ConnectionCatalogResult } from '@sema/shared'

let inFlight: Promise<ConnectionCatalogResult | null> | null = null

/**
 * The one in-flight catalog probe for this renderer. The Settings section's
 * forced open-fetch and the provider form's lazy backfill share it (the first
 * caller wins; a probe already running is fresh enough for either), so one
 * open never probes twice. Main serializes the writes behind it. A rejection
 * reaches every shared caller and clears the slot, so the next open retries.
 */
export function requestConnectionCatalog(
  request?: ConnectionCatalogRequest
): Promise<ConnectionCatalogResult | null> {
  if (inFlight) return inFlight
  inFlight = window.sema.connection.ensureCatalog(request).finally(() => {
    inFlight = null
  })
  return inFlight
}
