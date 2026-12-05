export const SITE_ORIGIN = 'https://biliotech.com'
export const THANKS_URL = `${SITE_ORIGIN}/contact/thanks/`
export const ERROR_URL = `${SITE_ORIGIN}/contact/?error=1`

/** 16 KiB. Checked against Content-Length and the bytes actually read. */
export const MAX_BODY_BYTES = 16 * 1024

export const TURNSTILE_VERIFY_URL =
  'https://challenges.cloudflare.com/turnstile/v0/siteverify'
export const TURNSTILE_ACTION = 'contact'
export const TURNSTILE_HOSTNAME = 'biliotech.com'
export const TURNSTILE_TIMEOUT_MS = 10_000
export const MAX_TURNSTILE_TOKEN_LENGTH = 2048

export const GLOBAL_RATE_KEY = 'global'
