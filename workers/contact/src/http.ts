import { MAX_BODY_BYTES, SITE_ORIGIN } from './constants'

export function isFormUrlEncoded(contentType: string | null): boolean {
  if (contentType === null) return false
  const mediaType = contentType.split(';', 1)[0]?.trim().toLowerCase()
  return mediaType === 'application/x-www-form-urlencoded'
}

export function contentLengthAllowed(
  header: string | null,
  maxBytes: number = MAX_BODY_BYTES
): boolean {
  if (header === null) return true
  if (header.length === 0 || header.length > 8) return false
  if (!/^\d+$/.test(header)) return false
  const value = Number(header)
  return Number.isSafeInteger(value) && value <= maxBytes
}

export function isTrustedNavigation(request: Request):
  | { ok: true }
  | { ok: false; code: 'origin' | 'fetch_site' } {
  if (request.headers.get('origin') !== SITE_ORIGIN) {
    return { ok: false, code: 'origin' }
  }
  const fetchSite = request.headers.get('sec-fetch-site')
  if (fetchSite !== null && fetchSite !== 'same-origin') {
    return { ok: false, code: 'fetch_site' }
  }
  return { ok: true }
}

const IPV4 =
  /^(?:(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\.){3}(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)$/

function isIpv6(value: string): boolean {
  if (value.length < 2 || value.length > 45) return false
  if (!value.includes(':')) return false
  if (!/^[0-9a-fA-F:.]+$/.test(value)) return false
  if (value.split('::').length > 2) return false
  return true
}

/** CF-Connecting-IP is set by Cloudflare and is the only address we trust. */
export function clientIp(request: Request): string | null {
  const value = request.headers.get('cf-connecting-ip')
  if (value === null) return null
  if (IPV4.test(value) || isIpv6(value)) return value
  return null
}

export type BodyReadResult =
  | { ok: true; bytes: Uint8Array }
  | { ok: false; code: 'body_size' | 'body_read' }

export async function readBodyLimited(
  body: ReadableStream<Uint8Array> | null,
  maxBytes: number = MAX_BODY_BYTES
): Promise<BodyReadResult> {
  if (!body) return { ok: true, bytes: new Uint8Array(0) }

  const reader = body.getReader()
  const chunks: Uint8Array[] = []
  let total = 0
  let failed: BodyReadResult | null = null

  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      if (!value || value.byteLength === 0) continue
      if (total + value.byteLength > maxBytes) {
        failed = { ok: false, code: 'body_size' }
        break
      }
      chunks.push(value)
      total += value.byteLength
    }
  } catch {
    failed = { ok: false, code: 'body_read' }
  } finally {
    try {
      await reader.cancel()
    } catch {
      // The body is already decided. Ignore cancellation failures.
    }
    try {
      reader.releaseLock()
    } catch {
      // The lock may already have been released with the stream.
    }
  }

  if (failed) return failed

  const bytes = new Uint8Array(total)
  let offset = 0
  for (const chunk of chunks) {
    bytes.set(chunk, offset)
    offset += chunk.byteLength
  }
  return { ok: true, bytes }
}

export function decodeUtf8(
  bytes: Uint8Array
): { ok: true; text: string } | { ok: false } {
  try {
    const text = new TextDecoder('utf-8', {
      fatal: true,
      ignoreBOM: true,
    }).decode(bytes)
    return { ok: true, text }
  } catch {
    return { ok: false }
  }
}

export async function discardBody(request: Request): Promise<void> {
  try {
    await request.body?.cancel()
  } catch {
    // Nothing to read, and the visitor only receives a redirect.
  }
}

export function honeypotTripped(params: URLSearchParams): boolean {
  return params.getAll('website').some((value) => value.length > 0)
}
