import { callNative, nativeApi } from '../native'

/**
 * The slice of better-sqlite3 that src/main/storage/database.ts uses (positional parameters, run/get/all, exec,
 * pragma, close), backed by the host's bundled SQLite. Calls are synchronous, like better-sqlite3.
 */

type BlobJson = { $b64: string }

function toBase64(bytes: Uint8Array): string {
  let binary = ''
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  }
  return btoa(binary)
}

function fromBase64(b64: string): Uint8Array {
  const binary = atob(b64)
  const out = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i)
  return out
}

function encodeParam(value: unknown): unknown {
  if (value === undefined || value === null) return null
  if (value instanceof Uint8Array) return { $b64: toBase64(value) } satisfies BlobJson
  if (value instanceof ArrayBuffer) return { $b64: toBase64(new Uint8Array(value)) } satisfies BlobJson
  if (typeof value === 'bigint') return Number(value)
  if (typeof value === 'boolean') return value ? 1 : 0
  return value
}

function decodeRow(row: Record<string, unknown>): Record<string, unknown> {
  for (const key of Object.keys(row)) {
    const v = row[key]
    if (v && typeof v === 'object' && '$b64' in (v as object)) {
      row[key] = fromBase64((v as BlobJson).$b64)
    }
  }
  return row
}

function encodeParams(params: unknown[]): string {
  const flat = params.length === 1 && Array.isArray(params[0]) ? (params[0] as unknown[]) : params
  return JSON.stringify(flat.map(encodeParam))
}

class Statement {
  constructor(private readonly sql: string) {}

  run(...params: unknown[]): { changes: number; lastInsertRowid: number } {
    return callNative(nativeApi().sqlRun(this.sql, encodeParams(params)))
  }

  all(...params: unknown[]): unknown[] {
    const rows = callNative<Record<string, unknown>[]>(nativeApi().sqlAll(this.sql, encodeParams(params)))
    return rows.map(decodeRow)
  }

  get(...params: unknown[]): unknown {
    return this.all(...params)[0]
  }
}

class Database {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  constructor(_path?: string) {}

  /** journal_mode and foreign_keys are set natively when the database opens. */
  pragma(source: string): unknown {
    const normalized = source.replace(/\s+/g, ' ').trim().toLowerCase()
    if (normalized.startsWith('journal_mode') || normalized.startsWith('foreign_keys')) return undefined
    return new Statement(`PRAGMA ${source}`).all()
  }

  exec(sql: string): this {
    callNative(nativeApi().sqlExec(sql))
    return this
  }

  prepare(sql: string): Statement {
    return new Statement(sql)
  }

  close(): void {
    // The host owns the connection's lifetime.
  }
}

// eslint-disable-next-line @typescript-eslint/no-namespace
declare namespace Database {
  type Database = InstanceType<typeof Database>
}

export default Database
