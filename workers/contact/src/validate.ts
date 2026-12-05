export const INQUIRY_TYPES = [
  'ご質問',
  '記事の誤りのご指摘',
  'お仕事のご依頼',
  'その他',
] as const

export type InquiryType = (typeof INQUIRY_TYPES)[number]

export interface ContactFields {
  name: string
  email: string
  type: string
  message: string
}

export interface ValidContact {
  name: string
  email: string
  type: InquiryType
  message: string
}

export type ValidationCode = 'name' | 'email' | 'type' | 'message'

/**
 * One unquoted mailbox: a single "@", no spaces or commas, no consecutive
 * dots, and ordinary local / domain labels (plus-addressing is allowed).
 */
const LOCAL_PART = /^[A-Za-z0-9](?:[A-Za-z0-9_+-]*[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9_+-]*[A-Za-z0-9])?)*$/
const DOMAIN_LABEL = /^[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?$/
const TLD = /^[A-Za-z]{2,}$/

function isDomainName(domain: string): boolean {
  if (domain.length === 0 || domain.length > 253) return false
  if (domain.includes('..')) return false
  const labels = domain.split('.')
  if (labels.length < 2) return false
  const tld = labels[labels.length - 1]
  if (!TLD.test(tld)) return false
  return labels.every(
    (label) =>
      label.length > 0 && label.length <= 63 && DOMAIN_LABEL.test(label)
  )
}

export function charLength(value: string): number {
  return Array.from(value).length
}

export function hasForbiddenChar(value: string): boolean {
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i)
    if (code <= 0x1f || code === 0x7f) return true
    if (code >= 0x80 && code <= 0x9f) return true
    if (code === 0x2028 || code === 0x2029) return true
  }
  return false
}

/** Strips control characters, keeps line breaks, then trims the ends. */
export function sanitizeMessage(input: string): string {
  let normalized = ''
  for (let i = 0; i < input.length; i++) {
    const code = input.charCodeAt(i)
    if (code === 0x0d) {
      if (input.charCodeAt(i + 1) === 0x0a) continue
      normalized += '\n'
      continue
    }
    if (code === 0x0a) {
      normalized += '\n'
      continue
    }
    if (code <= 0x1f || code === 0x7f) continue
    if (code >= 0x80 && code <= 0x9f) continue
    normalized += input[i]
  }
  return normalized.trim()
}

export function isMailbox(value: string): boolean {
  if (value.length === 0 || charLength(value) > 254) return false
  if (hasForbiddenChar(value)) return false
  if (value.includes(' ') || value.includes(',') || value.includes(';')) {
    return false
  }
  if (value.includes('..')) return false
  const separator = value.indexOf('@')
  if (separator <= 0 || separator !== value.lastIndexOf('@')) return false
  const local = value.slice(0, separator)
  const domain = value.slice(separator + 1)
  if (local.length === 0 || local.length > 64) return false
  if (!LOCAL_PART.test(local)) return false
  return isDomainName(domain)
}

export function isInquiryType(value: string): value is InquiryType {
  return (INQUIRY_TYPES as readonly string[]).includes(value)
}

export function validateContact(
  fields: ContactFields
): { ok: true; value: ValidContact } | { ok: false; code: ValidationCode } {
  if (hasForbiddenChar(fields.name)) return { ok: false, code: 'name' }
  const name = fields.name.trim()
  const nameLength = charLength(name)
  if (nameLength < 1 || nameLength > 100) return { ok: false, code: 'name' }

  if (hasForbiddenChar(fields.email)) return { ok: false, code: 'email' }
  const email = fields.email.trim()
  if (!isMailbox(email)) return { ok: false, code: 'email' }

  if (!isInquiryType(fields.type)) return { ok: false, code: 'type' }

  const message = sanitizeMessage(fields.message)
  const messageLength = charLength(message)
  if (messageLength < 10 || messageLength > 3000) {
    return { ok: false, code: 'message' }
  }

  return { ok: true, value: { name, email, type: fields.type, message } }
}

export function contactSubject(type: InquiryType): string {
  return `[biliotech お問い合わせ] ${type}`
}

export function contactText(value: ValidContact): string {
  return [
    'biliotech お問い合わせフォームから届いたメッセージです。',
    '',
    `種別: ${value.type}`,
    `お名前: ${value.name}`,
    `メールアドレス: ${value.email}`,
    '',
    '本文:',
    value.message,
  ].join('\n')
}
