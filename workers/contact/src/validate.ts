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

const MAILBOX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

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
  return MAILBOX.test(value)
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
