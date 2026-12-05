import { describe, expect, it } from 'vitest'
import { MAX_BODY_BYTES } from '../src/constants'
import {
  clientIp,
  contentLengthAllowed,
  honeypotTripped,
  isFormUrlEncoded,
  isTrustedNavigation,
  readBodyLimited,
} from '../src/http'

function request(headers: Record<string, string>): Request {
  return new Request('https://biliotech.com/api/contact', { headers })
}

describe('request checks', () => {
  it('accepts only the production origin and same-origin fetches', () => {
    expect(
      isTrustedNavigation(
        request({
          origin: 'https://biliotech.com',
          'sec-fetch-site': 'same-origin',
        })
      )
    ).toEqual({ ok: true })
    expect(
      isTrustedNavigation(request({ origin: 'https://biliotech.com' }))
    ).toEqual({ ok: true })
    expect(
      isTrustedNavigation(request({ origin: 'https://biliotech.com/' }))
    ).toEqual({ ok: false, code: 'origin' })
    expect(
      isTrustedNavigation(request({ origin: 'http://biliotech.com' }))
    ).toEqual({ ok: false, code: 'origin' })
    expect(
      isTrustedNavigation(request({ origin: 'https://www.biliotech.com' }))
    ).toEqual({ ok: false, code: 'origin' })
    expect(
      isTrustedNavigation(request({ origin: 'https://biliotech.com.evil.com' }))
    ).toEqual({ ok: false, code: 'origin' })
    expect(
      isTrustedNavigation(
        request({
          origin: 'https://biliotech.com',
          'sec-fetch-site': 'same-site',
        })
      )
    ).toEqual({ ok: false, code: 'fetch_site' })
    expect(
      isTrustedNavigation(
        request({
          origin: 'https://biliotech.com',
          'sec-fetch-site': 'cross-site',
        })
      )
    ).toEqual({ ok: false, code: 'fetch_site' })
  })

  it('accepts urlencoded bodies with an optional charset', () => {
    expect(isFormUrlEncoded('application/x-www-form-urlencoded')).toBe(true)
    expect(
      isFormUrlEncoded('application/x-www-form-urlencoded; charset=UTF-8')
    ).toBe(true)
    expect(isFormUrlEncoded('Application/X-WWW-Form-Urlencoded')).toBe(true)
    expect(isFormUrlEncoded('multipart/form-data')).toBe(false)
    expect(isFormUrlEncoded('application/json')).toBe(false)
    expect(isFormUrlEncoded(null)).toBe(false)
  })

  it('rejects a Content-Length above the encoded field ceiling', () => {
    expect(contentLengthAllowed(null)).toBe(true)
    expect(contentLengthAllowed(String(MAX_BODY_BYTES))).toBe(true)
    expect(contentLengthAllowed(String(MAX_BODY_BYTES + 1))).toBe(false)
    expect(contentLengthAllowed('0')).toBe(true)
    expect(contentLengthAllowed('abc')).toBe(false)
    expect(contentLengthAllowed('-1')).toBe(false)
    expect(contentLengthAllowed('16384 ')).toBe(false)
    expect(contentLengthAllowed('999999999')).toBe(false)
  })

  it('trusts only a plausible CF-Connecting-IP', () => {
    expect(clientIp(request({ 'cf-connecting-ip': '203.0.113.5' }))).toBe(
      '203.0.113.5'
    )
    expect(clientIp(request({ 'cf-connecting-ip': '2001:db8::1' }))).toBe(
      '2001:db8::1'
    )
    expect(clientIp(request({ 'x-forwarded-for': '203.0.113.5' }))).toBe(null)
    expect(clientIp(request({ 'cf-connecting-ip': '999.0.113.5' }))).toBe(null)
    expect(clientIp(request({ 'cf-connecting-ip': '203.0.113.5, 198.51.100.1' }))).toBe(
      null
    )
    expect(clientIp(request({ 'cf-connecting-ip': 'not-an-ip' }))).toBe(null)
  })

  it('treats any non-empty honeypot value as tripped', () => {
    expect(honeypotTripped(new URLSearchParams('website='))).toBe(false)
    expect(honeypotTripped(new URLSearchParams('name=a'))).toBe(false)
    expect(honeypotTripped(new URLSearchParams('website=%20'))).toBe(true)
    expect(honeypotTripped(new URLSearchParams('website=https://spam.test'))).toBe(
      true
    )
  })

  it('accepts the largest valid form body and stops past that ceiling', async () => {
    const fourByte = '𠀋'
    const email = `${fourByte.repeat(249)}@${fourByte.repeat(2)}.${fourByte}`
    const params = new URLSearchParams({
      website: '',
      name: fourByte.repeat(100),
      email,
      type: '記事の誤りのご指摘',
      message: fourByte.repeat(3000),
      'cf-turnstile-response': '%'.repeat(2048),
    })
    const encoded = new TextEncoder().encode(params.toString())
    expect(encoded.byteLength).toBeLessThanOrEqual(MAX_BODY_BYTES)
    expect(encoded.byteLength).toBeGreaterThan(16 * 1024)

    const japanese = new URLSearchParams({
      name: '山田太郎',
      email: 'taro@example.com',
      type: 'ご質問',
      message: 'あ'.repeat(3000),
      'cf-turnstile-response': 'turnstile-token',
    })
    const japaneseBytes = new TextEncoder().encode(japanese.toString())
    expect(japaneseBytes.byteLength).toBeLessThanOrEqual(MAX_BODY_BYTES)
    expect(japaneseBytes.byteLength).toBeGreaterThan(16 * 1024)
    const atLimit = new Uint8Array(MAX_BODY_BYTES)
    const over = new Uint8Array(MAX_BODY_BYTES + 1)
    const streamOf = (bytes: Uint8Array) =>
      new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(bytes.subarray(0, 100))
          controller.enqueue(bytes.subarray(100))
          controller.close()
        },
      })

    const allowed = await readBodyLimited(streamOf(atLimit))
    expect(allowed.ok).toBe(true)
    if (allowed.ok) expect(allowed.bytes.byteLength).toBe(MAX_BODY_BYTES)

    const rejected = await readBodyLimited(streamOf(over))
    expect(rejected).toEqual({ ok: false, code: 'body_size' })

    const broken = new ReadableStream<Uint8Array>({
      pull(controller) {
        controller.error(new Error('boom user@example.com'))
      },
    })
    expect(await readBodyLimited(broken)).toEqual({ ok: false, code: 'body_read' })
  })
})
