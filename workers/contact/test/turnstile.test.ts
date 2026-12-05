import { describe, expect, it, vi } from 'vitest'
import { TURNSTILE_VERIFY_URL } from '../src/constants'
import { verifyTurnstile } from '../src/turnstile'

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  })
}

const successBody = {
  success: true,
  action: 'contact',
  hostname: 'biliotech.com',
}

describe('verifyTurnstile', () => {
  it('posts the secret, token, and remote IP and requires action and hostname', async () => {
    const fetchImpl = vi.fn(
      async (_input: RequestInfo | URL, _init?: RequestInit) =>
        jsonResponse(successBody)
    )
    const result = await verifyTurnstile(fetchImpl, {
      secret: 'turnstile-secret',
      token: 'token-value',
      remoteIp: '203.0.113.10',
    })

    expect(result).toEqual({ ok: true })
    expect(fetchImpl).toHaveBeenCalledOnce()
    const [url, init] = fetchImpl.mock.calls[0] ?? []
    expect(url).toBe(TURNSTILE_VERIFY_URL)
    expect(init?.method).toBe('POST')
    expect(init?.redirect).not.toBe('error')
    expect(init?.body).toBeInstanceOf(URLSearchParams)
    const params = init?.body as URLSearchParams
    expect(params.get('secret')).toBe('turnstile-secret')
    expect(params.get('response')).toBe('token-value')
    expect(params.get('remoteip')).toBe('203.0.113.10')
    expect(init?.signal).toBeInstanceOf(AbortSignal)
  })

  it('fails closed unless success, action, and hostname all match', async () => {
    const cases = [
      { success: false, action: 'contact', hostname: 'biliotech.com' },
      { success: 'true', action: 'contact', hostname: 'biliotech.com' },
      { success: true, action: 'login', hostname: 'biliotech.com' },
      { success: true, hostname: 'biliotech.com' },
      { success: true, action: 'contact', hostname: 'evil.example' },
      { success: true, action: 'contact', hostname: 'www.biliotech.com' },
      { success: true, action: 'contact' },
    ]
    for (const body of cases) {
      const fetchImpl = vi.fn(async () => jsonResponse(body))
      const result = await verifyTurnstile(fetchImpl, {
        secret: 'turnstile-secret',
        token: 'token-value',
        remoteIp: '203.0.113.10',
      })
      expect(result).toEqual({ ok: false, code: 'rejected' })
    }
  })

  it('does not call siteverify for a missing, empty, or oversized token', async () => {
    const fetchImpl = vi.fn()
    for (const token of ['', 'x'.repeat(2049), 'token\nvalue']) {
      const result = await verifyTurnstile(fetchImpl, {
        secret: 'turnstile-secret',
        token,
        remoteIp: '203.0.113.10',
      })
      expect(result).toEqual({ ok: false, code: 'missing_token' })
    }
    expect(fetchImpl).not.toHaveBeenCalled()
  })

  it('does not call siteverify when the secret is missing', async () => {
    const fetchImpl = vi.fn()
    const result = await verifyTurnstile(fetchImpl, {
      secret: '',
      token: 'token-value',
      remoteIp: '203.0.113.10',
    })
    expect(result).toEqual({ ok: false, code: 'config' })
    expect(fetchImpl).not.toHaveBeenCalled()
  })

  it('fails closed on HTTP errors, bad JSON, timeouts, and network errors', async () => {
    const http = vi.fn(async () =>
      jsonResponse({ success: true, action: 'contact', hostname: 'biliotech.com' }, 500)
    )
    expect(
      await verifyTurnstile(http, {
        secret: 's',
        token: 'token',
        remoteIp: '203.0.113.10',
      })
    ).toEqual({ ok: false, code: 'http' })

    const badJson = vi.fn(async () => new Response('not-json', { status: 200 }))
    expect(
      await verifyTurnstile(badJson, {
        secret: 's',
        token: 'token',
        remoteIp: '203.0.113.10',
      })
    ).toEqual({ ok: false, code: 'bad_json' })

    const timeout = vi.fn(async () => {
      throw new DOMException('The operation was aborted due to timeout', 'TimeoutError')
    })
    expect(
      await verifyTurnstile(timeout, {
        secret: 's',
        token: 'token',
        remoteIp: '203.0.113.10',
      })
    ).toEqual({ ok: false, code: 'timeout' })

    const network = vi.fn(async () => {
      throw new TypeError('network down')
    })
    expect(
      await verifyTurnstile(network, {
        secret: 's',
        token: 'token',
        remoteIp: '203.0.113.10',
      })
    ).toEqual({ ok: false, code: 'http' })
  })

  it('trims surrounding whitespace on the secret before calling siteverify', async () => {
    const fetchImpl = vi.fn(async () =>
      jsonResponse(successBody)
    )
    const result = await verifyTurnstile(fetchImpl, {
      secret: '  turnstile-secret  ',
      token: 'token-value',
      remoteIp: '203.0.113.10',
    })
    expect(result).toEqual({ ok: true })
    const params = fetchImpl.mock.calls[0]?.[1]?.body as URLSearchParams
    expect(params.get('secret')).toBe('turnstile-secret')
  })

  it('reads siteverify error-codes from an HTTP 400 body as rejected', async () => {
    const fetchImpl = vi.fn(async () =>
      jsonResponse(
        { success: false, 'error-codes': ['invalid-input-secret'] },
        400
      )
    )
    expect(
      await verifyTurnstile(fetchImpl, {
        secret: 's',
        token: 'token',
        remoteIp: '203.0.113.10',
      })
    ).toEqual({
      ok: false,
      code: 'rejected',
      errors: ['invalid-input-secret'],
    })
  })
})
