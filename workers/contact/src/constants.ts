export const SITE_ORIGIN = 'https://biliotech.com'
export const THANKS_URL = `${SITE_ORIGIN}/contact/thanks/`
export const ERROR_URL = `${SITE_ORIGIN}/contact/?error=1`

export const TURNSTILE_VERIFY_URL =
  'https://challenges.cloudflare.com/turnstile/v0/siteverify'
export const TURNSTILE_ACTION = 'contact'
export const TURNSTILE_HOSTNAME = 'biliotech.com'
export const TURNSTILE_TIMEOUT_MS = 10_000
export const MAX_TURNSTILE_TOKEN_LENGTH = 2048

/**
 * A code point becomes at most four UTF-8 bytes, and form encoding writes
 * each of those bytes as `%XX`. One accepted character can therefore occupy
 * 12 bytes. The token is at most 2048 characters, and each of those can be
 * percent-encoded to three bytes. The cap is the sum of those ceilings for
 * the six fields a valid submission sends. Checked against Content-Length
 * and the bytes actually read.
 */
const ENCODED_BYTES_PER_CODE_POINT = 12
const ENCODED_BYTES_PER_TOKEN_CHAR = 3
const MAX_NAME_CHARS = 100
const MAX_EMAIL_CHARS = 254
const MAX_MESSAGE_CHARS = 3000
const MAX_TYPE_CHARS = 9

function encodedField(name: string, chars: number, bytesPerChar: number): number {
  return name.length + 1 + chars * bytesPerChar
}

export const MAX_BODY_BYTES =
  encodedField('website', 0, ENCODED_BYTES_PER_CODE_POINT) +
  encodedField('name', MAX_NAME_CHARS, ENCODED_BYTES_PER_CODE_POINT) +
  encodedField('email', MAX_EMAIL_CHARS, ENCODED_BYTES_PER_CODE_POINT) +
  encodedField('type', MAX_TYPE_CHARS, ENCODED_BYTES_PER_CODE_POINT) +
  encodedField('message', MAX_MESSAGE_CHARS, ENCODED_BYTES_PER_CODE_POINT) +
  encodedField(
    'cf-turnstile-response',
    MAX_TURNSTILE_TOKEN_LENGTH,
    ENCODED_BYTES_PER_TOKEN_CHAR
  ) +
  5

export const GLOBAL_RATE_KEY = 'global'
