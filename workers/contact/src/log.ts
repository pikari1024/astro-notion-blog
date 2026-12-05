const RESULT_CODES = [
  'method',
  'origin',
  'fetch_site',
  'content_type',
  'body_size',
  'body_read',
  'body_encoding',
  'honeypot',
  'no_ip',
  'rate_ip',
  'rate_global',
  'rate_error',
  'config',
  'turnstile_missing',
  'turnstile_timeout',
  'turnstile_http',
  'turnstile_bad_json',
  'turnstile_rejected',
  'validation_name',
  'validation_email',
  'validation_type',
  'validation_message',
  'send_ok',
  'send_fail',
] as const

export type ResultCode = (typeof RESULT_CODES)[number]

const SAFE_ERROR_CODE = /^E_[A-Z0-9_]+$/
const SAFE_DETAIL = /^[a-z0-9-]{1,64}$/

/** Logs a fixed result code. Never pass request contents, addresses, or IP addresses. */
export function logResult(
  code: ResultCode,
  errorCode?: string,
  details?: string[]
): void {
  const payload: { result: ResultCode; error?: string; errors?: string[] } = {
    result: code,
  }
  if (errorCode && SAFE_ERROR_CODE.test(errorCode)) {
    payload.error = errorCode
  }
  if (details) {
    const errors = details.filter((item) => SAFE_DETAIL.test(item)).slice(0, 8)
    if (errors.length > 0) payload.errors = errors
  }
  console.log(JSON.stringify(payload))
}

export function readMailErrorCode(error: unknown): string | undefined {
  if (typeof error !== 'object' || error === null || !('code' in error)) {
    return undefined
  }
  const code = error.code
  if (typeof code !== 'string' || !SAFE_ERROR_CODE.test(code)) {
    return undefined
  }
  return code
}
