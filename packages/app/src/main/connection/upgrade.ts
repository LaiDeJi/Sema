import type { ConnectionRecord } from '@sema/shared'

/**
 * Upgrade path for connections saved before the credential generation existed.
 *
 * The version is a non-secret token that changes whenever the stored secret is
 * written. It lets the model-catalog cache reject a probe made with an older
 * key without keeping key-derived data in `connections.json`. A legacy record
 * receives exactly one token through the ordinary atomic record write.
 */
export interface ConnectionUpgradeDeps {
  loadRecord(): Promise<ConnectionRecord | null>
  writeRecord(record: ConnectionRecord): Promise<void>
  newCredentialVersion(): string
}

export interface ConnectionUpgradeResult {
  record: ConnectionRecord | null
  upgraded: boolean
}

export async function upgradeConnectionRecord(
  deps: ConnectionUpgradeDeps
): Promise<ConnectionUpgradeResult> {
  const existing = await deps.loadRecord()
  if (!existing || existing.credentialVersion !== undefined) {
    return { record: existing, upgraded: false }
  }

  const record: ConnectionRecord = {
    ...existing,
    credentialVersion: deps.newCredentialVersion()
  }
  // A catalog without a generation cannot be current: its evidence was made
  // before the token existed. Dropping it makes the next lazy probe refill it
  // instead of presenting a stale list.
  if (record.modelCatalog !== undefined) delete record.modelCatalog

  await deps.writeRecord(record)
  return { record, upgraded: true }
}
