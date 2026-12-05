import { afterEach, describe, expect, it, vi } from 'vitest'
import { ERROR_URL, MAX_BODY_BYTES, THANKS_URL } from '../src/constants'
import { handleContact, type ContactEnv } from '../src/index'

const IP = '203.0.113.8'
const TOKEN = 'turnstile-token'
const SECRET = 'turnstile-secret'
const RECIPIENT = 'owner@example.com'
const SENDER = 'contact-form@biliotech.com'
const VISITOR = 'taro@example.com'
const MESSAGE = '記事のこの部分について教えてください。'

function form(extra: Record<string, string> = {}): string {
  const params = new URLSearchParams({
    name: '山田 太郎',
    email: VISITOR,
    type: 'ご質問',
    message: MESSAGE,
    'cf-turnstile-response': TOKEN,
    ...extra,
  })
  return params.toString()
}

function post(
  body: string,
  headers: Record<string, string> = {}
): Request {
  return new Request('https://evil.example/api/contact?next=https://phish.example', {
    method: 'POST',
    headers: {
      origin: 'https://biliotech.com',
      'sec-fetch-site': 'same-origin',
      'content-type': 'application/x-www-form-urlencoded',
      'cf-connecting-ip': IP,
      ...headers,
    },
    body,
  })
}

function turnstileOk(): Response {
  return new Response(
    JSON.stringify({
      success: true,
      action: 'contact',
      hostname: 'biliotech.com',
    }),
    { status: 200, headers: { 'content-type': 'application/json' } }
  )
}

function createEnv(overrides: Partial<ContactEnv> = {}): {
  env: ContactEnv
  sent: unknown[]
  limits: string[]
} {
  const sent: unknown[] = []
  const limits: string[] = []
  const env = {
    CONTACT_FROM_EMAIL: SENDER,
    CONTACT_TO_EMAIL: RECIPIENT,
    TURNSTILE_SECRET_KEY: SECRET,
    EMAIL: {
      async send(message: unknown) {
        sent.push(message)
        return { messageId: 'msg-1' }
      },
    },
    RATE_LIMIT_IP: {
      async limit({ key }: { key: string }) {
        limits.push(`ip:${key}`)
        return { success: true }
      },
    },
    RATE_LIMIT_GLOBAL: {
      async limit({ key }: { key: string }) {
        limits.push(`global:${key}`)
        return { success: true }
      },
    },
    ...overrides,
  } as ContactEnv
  return { env, sent, limits }
}

function assertSafeLogs(logs: string[], forbidden: string[]): void {
  expect(logs.length).toBeGreaterThan(0)
  for (const line of logs) {
    const parsed = JSON.parse(line) as { result?: string; error?: string }
    expect(parsed.result).toMatch(/^[a-z0-9_]+$/)
    const keys = Object.keys(parsed).sort()
    if (parsed.error === undefined) {
      expect(keys).toEqual(['result'])
    } else {
      expect(keys).toEqual(['error', 'result'])
      expect(parsed.error).toMatch(/^E_[A-Z0-9_]+$/)
    }
    for (const secret of forbidden) {
      expect(line.includes(secret)).toBe(false)
    }
  }
}

describe('handleContact', () => {
  const logs: string[] = []

  afterEach(() => {
    vi.restoreAllMocks()
  })

  function captureLogs(): void {
    logs.length = 0
    vi.spyOn(console, 'log').mockImplementation((message) => {
      logs.push(String(message))
    })
  }

  it('rejects anything other than POST before looking at the origin', async () => {
    captureLogs()
    const { env, sent, limits } = createEnv()
    const response = await handleContact(
      new Request('https://biliotech.com/api/contact', { method: 'PUT' }),
      env
    )
    expect(response.status).toBe(303)
    expect(response.headers.get('location')).toBe(ERROR_URL)
    expect(sent).toEqual([])
    expect(limits).toEqual([])
    expect(JSON.parse(logs[0] ?? '{}')).toEqual({ result: 'method' })
  })

  it('rejects a foreign origin and a cross-site fetch before the body is accepted', async () => {
    captureLogs()
    const { env, sent } = createEnv()
    const fetchImpl = vi.fn()
    const response = await handleContact(
      post(form(), { origin: 'https://evil.example', 'sec-fetch-site': 'cross-site' }),
      env,
      { fetchImpl }
    )
    expect(response.headers.get('location')).toBe(ERROR_URL)
    expect(JSON.parse(logs[0] ?? '{}')).toEqual({ result: 'origin' })
    expect(fetchImpl).not.toHaveBeenCalled()
    expect(sent).toEqual([])

    logs.length = 0
    const fetchSite = await handleContact(
      post(form(), { 'sec-fetch-site': 'cross-site' }),
      env,
      { fetchImpl }
    )
    expect(fetchSite.headers.get('location')).toBe(ERROR_URL)
    expect(JSON.parse(logs[0] ?? '{}')).toEqual({ result: 'fetch_site' })
  })

  it('accepts a 3000-character Japanese message', async () => {
    captureLogs()
    const { env, sent } = createEnv()
    const fetchImpl = vi.fn(async () => turnstileOk())
    const message = 'あ'.repeat(3000)
    const response = await handleContact(
      post(form({ name: 'あ'.repeat(100), message })),
      env,
      { fetchImpl }
    )
    expect(response.headers.get('location')).toBe(THANKS_URL)
    expect(sent).toHaveLength(1)
    expect(JSON.parse(logs[0] ?? '{}')).toEqual({ result: 'send_ok' })
  })

  it('rejects a body over the encoded ceiling without sending', async () => {
    captureLogs()
    const { env, sent, limits } = createEnv()
    const response = await handleContact(post('a'.repeat(MAX_BODY_BYTES + 1)), env)
    expect(response.headers.get('location')).toBe(ERROR_URL)
    expect(JSON.parse(logs[0] ?? '{}')).toEqual({ result: 'body_size' })
    expect(limits).toEqual([])
    expect(sent).toEqual([])
    expect((await response.text()).includes('a'.repeat(20))).toBe(false)
  })

  it('pretends a filled honeypot succeeded and sends nothing', async () => {
    captureLogs()
    const { env, sent, limits } = createEnv()
    const fetchImpl = vi.fn()
    const response = await handleContact(
      post(form({ website: 'https://spam.test', email: 'not-an-email' })),
      env,
      { fetchImpl }
    )
    expect(response.status).toBe(303)
    expect(response.headers.get('location')).toBe(THANKS_URL)
    expect(response.headers.get('cache-control')).toBe('no-store')
    expect(limits).toEqual([])
    expect(fetchImpl).not.toHaveBeenCalled()
    expect(sent).toEqual([])
    expect(JSON.parse(logs[0] ?? '{}')).toEqual({ result: 'honeypot' })
  })

  it('stops at the IP limit before Turnstile or the global limit', async () => {
    captureLogs()
    const { env, sent, limits } = createEnv({
      RATE_LIMIT_IP: {
        async limit({ key }) {
          limits.push(`ip:${key}`)
          return { success: false }
        },
      },
    })
    const fetchImpl = vi.fn()
    const response = await handleContact(post(form()), env, { fetchImpl })
    expect(response.headers.get('location')).toBe(ERROR_URL)
    expect(limits).toEqual([`ip:${IP}`])
    expect(fetchImpl).not.toHaveBeenCalled()
    expect(sent).toEqual([])
    expect(JSON.parse(logs[0] ?? '{}')).toEqual({ result: 'rate_ip' })
  })

  it('fails closed when Cloudflare did not provide an IP', async () => {
    captureLogs()
    const { env, limits, sent } = createEnv()
    const response = await handleContact(
      post(form(), { 'cf-connecting-ip': '', 'x-forwarded-for': IP }),
      env
    )
    expect(response.headers.get('location')).toBe(ERROR_URL)
    expect(limits).toEqual([])
    expect(sent).toEqual([])
    expect(JSON.parse(logs[0] ?? '{}')).toEqual({ result: 'no_ip' })
  })

  it('sends only structured fields to the secret recipient and redirects to thanks', async () => {
    captureLogs()
    const { env, sent, limits } = createEnv()
    const fetchImpl = vi.fn(async () => turnstileOk())
    const response = await handleContact(
      post(form(), {
        'content-type': 'application/x-www-form-urlencoded; charset=UTF-8',
      }),
      env,
      { fetchImpl }
    )

    expect(response.status).toBe(303)
    expect(response.headers.get('location')).toBe(THANKS_URL)
    expect(response.headers.get('location')).not.toContain('phish.example')
    expect(limits).toEqual([`ip:${IP}`, 'global:global'])
    expect(fetchImpl).toHaveBeenCalledOnce()
    expect(sent).toEqual([
      {
        to: RECIPIENT,
        from: SENDER,
        replyTo: VISITOR,
        subject: '[biliotech お問い合わせ] ご質問',
        text: expect.stringContaining(MESSAGE),
      },
    ])
    const mail = sent[0] as Record<string, unknown>
    expect(mail.html).toBeUndefined()
    expect(mail.headers).toBeUndefined()
    expect(Object.keys(mail).sort()).toEqual([
      'from',
      'replyTo',
      'subject',
      'text',
      'to',
    ])
    expect(String(mail.text).includes(IP)).toBe(false)
    expect(String(mail.text).includes(TOKEN)).toBe(false)
    assertSafeLogs(logs, [VISITOR, MESSAGE, TOKEN, SECRET, IP, RECIPIENT])
    expect((await response.text()).includes(VISITOR)).toBe(false)
  })

  it('does not send when Turnstile or validation fails', async () => {
    captureLogs()
    const { env, sent } = createEnv()
    const rejected = vi.fn(async () =>
      new Response(JSON.stringify({ success: false }), { status: 200 })
    )
    const turnstile = await handleContact(post(form()), env, { fetchImpl: rejected })
    expect(turnstile.headers.get('location')).toBe(ERROR_URL)
    expect(sent).toEqual([])
    expect(JSON.parse(logs[0] ?? '{}')).toEqual({ result: 'turnstile_rejected' })

    logs.length = 0
    const invalid = await handleContact(
      post(form({ name: '山田\n太郎' })),
      env,
      { fetchImpl: vi.fn(async () => turnstileOk()) }
    )
    expect(invalid.headers.get('location')).toBe(ERROR_URL)
    expect(sent).toEqual([])
    expect(JSON.parse(logs[0] ?? '{}')).toEqual({ result: 'validation_name' })
  })

  it('does not send when a secret is missing, and logs only a safe mail error code', async () => {
    captureLogs()
    const missing = createEnv({ CONTACT_TO_EMAIL: undefined })
    const fetchImpl = vi.fn(async () => turnstileOk())
    const response = await handleContact(post(form()), missing.env, { fetchImpl })
    expect(response.headers.get('location')).toBe(ERROR_URL)
    expect(missing.sent).toEqual([])
    expect(JSON.parse(logs[0] ?? '{}')).toEqual({ result: 'config' })

    logs.length = 0
    const failing = createEnv({
      EMAIL: {
        async send() {
          const error = new Error(`rejected ${RECIPIENT}`) as Error & { code: string }
          error.code = 'E_SENDER_NOT_VERIFIED'
          throw error
        },
      },
    })
    const failed = await handleContact(post(form()), failing.env, { fetchImpl })
    expect(failed.headers.get('location')).toBe(ERROR_URL)
    expect(JSON.parse(logs[0] ?? '{}')).toEqual({
      result: 'send_fail',
      error: 'E_SENDER_NOT_VERIFIED',
    })
    assertSafeLogs(logs, [RECIPIENT, VISITOR, MESSAGE])

    logs.length = 0
    const unsafe = createEnv({
      EMAIL: {
        async send() {
          const error = new Error(RECIPIENT) as Error & { code: string }
          error.code = RECIPIENT
          throw error
        },
      },
    })
    await handleContact(post(form()), unsafe.env, { fetchImpl })
    expect(JSON.parse(logs[0] ?? '{}')).toEqual({ result: 'send_fail' })
    expect(logs[0]?.includes(RECIPIENT)).toBe(false)
  })
})
