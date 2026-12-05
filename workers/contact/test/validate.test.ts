import { describe, expect, it } from 'vitest'
import {
  INQUIRY_TYPES,
  contactSubject,
  contactText,
  isMailbox,
  sanitizeMessage,
  validateContact,
} from '../src/validate'

const valid = {
  name: '山田 太郎',
  email: 'taro@example.com',
  type: 'ご質問',
  message: '記事のこの部分について教えてください。',
}

describe('validateContact', () => {
  it('accepts a normal inquiry and trims the name and email', () => {
    const result = validateContact({
      ...valid,
      name: '  山田 太郎  ',
      email: '  taro@example.com  ',
    })
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.value.name).toBe('山田 太郎')
    expect(result.value.email).toBe('taro@example.com')
    expect(result.value.type).toBe('ご質問')
  })

  it('locks the inquiry types to the form options', () => {
    expect(INQUIRY_TYPES).toEqual([
      'ご質問',
      '記事の誤りのご指摘',
      'お仕事のご依頼',
      'その他',
    ])
    for (const type of INQUIRY_TYPES) {
      expect(validateContact({ ...valid, type }).ok).toBe(true)
    }
  })

  it('rejects an unknown or padded type', () => {
    expect(validateContact({ ...valid, type: '営業' }).ok).toBe(false)
    expect(validateContact({ ...valid, type: 'ご質問 ' }).ok).toBe(false)
    expect(validateContact({ ...valid, type: '' }).ok).toBe(false)
  })

  it('enforces the name length in characters and rejects line breaks', () => {
    expect(validateContact({ ...valid, name: '' }).ok).toBe(false)
    expect(validateContact({ ...valid, name: '   ' }).ok).toBe(false)
    expect(validateContact({ ...valid, name: 'あ'.repeat(100) }).ok).toBe(true)
    expect(validateContact({ ...valid, name: 'あ'.repeat(101) }).ok).toBe(false)
    expect(validateContact({ ...valid, name: '山田\n太郎' }).ok).toBe(false)
    expect(validateContact({ ...valid, name: '山田\r太郎' }).ok).toBe(false)
    expect(validateContact({ ...valid, name: '山田\u2028太郎' }).ok).toBe(false)
    expect(validateContact({ ...valid, name: '山田\u0000太郎' }).ok).toBe(false)
  })

  it('enforces local-part and total length, and rejects line breaks', () => {
    const local64 = 'a'.repeat(64)
    const local65 = 'a'.repeat(65)
    expect(validateContact({ ...valid, email: `${local64}@b.co` }).ok).toBe(
      true
    )
    expect(validateContact({ ...valid, email: `${local65}@b.co` }).ok).toBe(
      false
    )

    const label = 'a'.repeat(63)
    // 64 + "@" + 63 + "." + 63 + "." + 58 + ".co" = 254
    const at254 = `${local64}@${label}.${label}.${'a'.repeat(58)}.co`
    // 64 + "@" + 63 + "." + 63 + "." + 59 + ".co" = 255
    const at255 = `${local64}@${label}.${label}.${'a'.repeat(59)}.co`
    expect(at254).toHaveLength(254)
    expect(at255).toHaveLength(255)
    expect(validateContact({ ...valid, email: at254 }).ok).toBe(true)
    expect(validateContact({ ...valid, email: at255 }).ok).toBe(false)
    expect(validateContact({ ...valid, email: 'not-an-email' }).ok).toBe(false)
    expect(validateContact({ ...valid, email: 'a@b' }).ok).toBe(false)
    expect(validateContact({ ...valid, email: 'a@b.c' }).ok).toBe(false)
    expect(validateContact({ ...valid, email: 'a@b.co' }).ok).toBe(true)
    expect(validateContact({ ...valid, email: 'a b@c.co' }).ok).toBe(false)
    expect(validateContact({ ...valid, email: 'taro@example.com\n' }).ok).toBe(
      false
    )
    expect(validateContact({ ...valid, email: 'taro@example.com\rBcc: x' }).ok).toBe(
      false
    )
  })

  it('strips controls from the message, keeps newlines, then checks 10 to 3000 characters', () => {
    expect(sanitizeMessage('123456789\r\nあ')).toBe('123456789\nあ')
    expect(sanitizeMessage('あい\u0001うえ')).toBe('あいうえ')
    expect(sanitizeMessage('\u0085hello\u009f')).toBe('hello')

    expect(validateContact({ ...valid, message: 'あ'.repeat(9) }).ok).toBe(false)
    expect(validateContact({ ...valid, message: 'あ'.repeat(10) }).ok).toBe(true)
    expect(validateContact({ ...valid, message: 'あ'.repeat(3000) }).ok).toBe(
      true
    )
    expect(validateContact({ ...valid, message: 'あ'.repeat(3001) }).ok).toBe(
      false
    )
    expect(
      validateContact({ ...valid, message: `${'あ'.repeat(9)}\u0007` }).ok
    ).toBe(false)

    const result = validateContact({
      ...valid,
      message: `123456789\r\nあ\u0001`,
    })
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.value.message).toBe('123456789\nあ')
    expect(result.value.message.includes('\r')).toBe(false)
    expect(result.value.message.includes('\u0001')).toBe(false)
  })

  it('builds a fixed subject and a text body without the IP address', () => {
    const result = validateContact(valid)
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(contactSubject(result.value.type)).toBe(
      '[biliotech お問い合わせ] ご質問'
    )
    const text = contactText(result.value)
    expect(text).toContain('お名前: 山田 太郎')
    expect(text).toContain('メールアドレス: taro@example.com')
    expect(text).toContain('本文:\n記事のこの部分について教えてください。')
    expect(text.includes('203.0.113.5')).toBe(false)
  })

  it('rejects mailbox values that are not a simple address', () => {
    expect(isMailbox('owner@example.com')).toBe(true)
    expect(isMailbox('')).toBe(false)
    expect(isMailbox('owner@example.com\n')).toBe(false)
    expect(isMailbox('not-an-email')).toBe(false)
  })

  it('accepts one ordinary address, including plus-tag and dotted labels', () => {
    expect(isMailbox('taro@example.com')).toBe(true)
    expect(isMailbox('taro+tag@example.com')).toBe(true)
    expect(isMailbox('first.last@mail-server.example.co.jp')).toBe(true)
    expect(isMailbox('a@b.co')).toBe(true)
  })

  it('rejects commas, spaces, extra @, quotes, and consecutive dots', () => {
    expect(isMailbox('foo@bar.com,evil.com')).toBe(false)
    expect(isMailbox('foo@bar.com,x@y.z')).toBe(false)
    expect(isMailbox('foo bar@example.com')).toBe(false)
    expect(isMailbox('foo@bar com')).toBe(false)
    expect(isMailbox('foo@bar.com;x@y.z')).toBe(false)
    expect(isMailbox('foo@bar.com@evil.com')).toBe(false)
    expect(isMailbox('"foo"@example.com')).toBe(false)
    expect(isMailbox('foo@bar..com')).toBe(false)
    expect(isMailbox('foo..bar@example.com')).toBe(false)
    expect(isMailbox('.foo@example.com')).toBe(false)
    expect(isMailbox('foo.@example.com')).toBe(false)
    expect(isMailbox('foo@-bar.com')).toBe(false)
    expect(isMailbox('foo@bar-.com')).toBe(false)
    expect(isMailbox('foo@bar.c')).toBe(false)
    expect(isMailbox('foo@bar')).toBe(false)
  })
})
