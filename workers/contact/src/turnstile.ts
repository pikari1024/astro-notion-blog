import {
  MAX_TURNSTILE_TOKEN_LENGTH,
  TURNSTILE_ACTION,
  TURNSTILE_HOSTNAME,
  TURNSTILE_TIMEOUT_MS,
  TURNSTILE_VERIFY_URL,
} from './constants'
import { hasForbiddenChar } from './validate'

export type TurnstileCode =
  | 'ok'
  | 'missing_token'
  | 'timeout'
  | 'http'
  | 'bad_json'
  | 'rejected'
  | 'config'

export function isUsableSecret(value: string | undefined): value is string {
  if (typeof value !== 'string') return false
  const trimmed = value.trim()
  if (trimmed.length === 0 || trimmed.length > 4096) return false
  return !hasForbiddenChar(trimmed)
}

export function isPlausibleToken(token: string): boolean {
  if (token.length === 0 || token.length > MAX_TURNSTILE_TOKEN_LENGTH) {
    return false
  }
  return !hasForbiddenChar(token)
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isTimeout(error: unknown): boolean {
  if (typeof error !== 'object' || error === null || !('name' in error)) {
    return false
  }
  return error.name === 'TimeoutError' || error.name === 'AbortError'
}

const SAFE_SITEVERIFY_ERROR = /^[a-z0-9-]{1,64}$/

export function allowlistedSiteverifyErrors(
  payload: Record<string, unknown>
): string[] | undefined {
  const raw = payload['error-codes']
  if (!Array.isArray(raw)) return undefined
  const errors = raw.filter(
    (code): code is string =>
      typeof code === 'string' && SAFE_SITEVERIFY_ERROR.test(code)
  )
  return errors.length > 0 ? errors : undefined
}

export type TurnstileFailure = {
  ok: false
  code: Exclude<TurnstileCode, 'ok'>
  errors?: string[]
}

export async function verifyTurnstile(
  fetchImpl: typeof fetch,
  input: { secret: string; token: string; remoteIp: string }
): Promise<{ ok: true } | TurnstileFailure> {
  const secret = input.secret.trim()
  if (!isUsableSecret(secret)) return { ok: false, code: 'config' }
  if (!isPlausibleToken(input.token)) {
    return { ok: false, code: 'missing_token' }
  }

  let response: Response
  try {
    response = await fetchImpl(TURNSTILE_VERIFY_URL, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        secret,
        response: input.token,
        remoteip: input.remoteIp,
      }),
      // Do not set redirect: "error". That mode only works with compatibility
      // date 2026-12-22 or the fetch_redirect_error flag. On 2026-12-05,
      // fetch() rejects with a TypeError before the request is sent.
      cache: 'no-store',
      signal: AbortSignal.timeout(TURNSTILE_TIMEOUT_MS),
    })
  } catch (error) {
    if (isTimeout(error)) return { ok: false, code: 'timeout' }
    return { ok: false, code: 'http' }
  }

  let payload: unknown
  try {
    payload = await response.json()
  } catch {
    return { ok: false, code: response.ok ? 'bad_json' : 'http' }
  }
  if (!isRecord(payload)) {
    return { ok: false, code: response.ok ? 'bad_json' : 'http' }
  }
  // siteverify returns HTTP 400 for an invalid or missing secret, with
  // success: false and error-codes in the body. Read that as rejected.
  if (payload.success !== true) {
    return {
      ok: false,
      code: 'rejected',
      errors: allowlistedSiteverifyErrors(payload),
    }
  }
  if (!response.ok) return { ok: false, code: 'http' }
  if (payload.action !== TURNSTILE_ACTION) return { ok: false, code: 'rejected' }
  if (payload.hostname !== TURNSTILE_HOSTNAME) {
    return { ok: false, code: 'rejected' }
  }
  return { ok: true }
}
