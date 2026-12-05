/** A random identifier for stored records. */
export function newId(): string {
  return crypto.randomUUID();
}

/** Identifiers in stored data and backups: letters, digits, "-" and "_", at most 64 characters. */
export const ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;

export function nowIso(): string {
  return new Date().toISOString();
}
