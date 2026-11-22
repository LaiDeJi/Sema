/**
 * Shared IPC argument validation. Every registration checks its raw payload
 * with these before a store reads a file or a run reads the connection.
 */
export function objectBody(raw: unknown, code: string): Record<string, unknown> {
  if (typeof raw !== 'object' || raw === null) throw new Error(code)
  return raw as Record<string, unknown>
}

/** A required non-empty string; the code names the field for the renderer. */
export function requiredString(value: unknown, code: string): string {
  if (typeof value !== 'string' || value.length === 0) throw new Error(code)
  return value
}

/** An id is a required string with the same empty/invalid rule. */
export function requiredId(value: unknown, code: string): string {
  return requiredString(value, code)
}

export function requiredBoolean(value: unknown, code: string): boolean {
  if (typeof value !== 'boolean') throw new Error(code)
  return value
}

/** Nullish becomes null; any other non-string is invalid. */
export function optionalString(value: unknown, code: string): string | null {
  if (value === undefined || value === null) return null
  if (typeof value !== 'string') throw new Error(code)
  return value
}
