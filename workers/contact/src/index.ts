import { ERROR_URL, GLOBAL_RATE_KEY, THANKS_URL } from './constants'
import {
  clientIp,
  contentLengthAllowed,
  decodeUtf8,
  discardBody,
  honeypotTripped,
  isFormUrlEncoded,
  isTrustedNavigation,
  readBodyLimited,
} from './http'
import { logResult, readMailErrorCode, type ResultCode } from './log'
import {
  isUsableSecret,
  verifyTurnstile,
  type TurnstileCode,
} from './turnstile'
import {
  contactSubject,
  contactText,
  isMailbox,
  validateContact,
  type ValidationCode,
} from './validate'

interface OutboundMail {
  to: string
  from: string
  subject: string
  text: string
  replyTo: string
}

/** Generated from wrangler.jsonc. Secrets are required by name and still checked at runtime. */
export type ContactEnv = Env

export interface HandlerDeps {
  fetchImpl?: typeof fetch
}

const VALIDATION_CODES: Record<ValidationCode, ResultCode> = {
  name: 'validation_name',
  email: 'validation_email',
  type: 'validation_type',
  message: 'validation_message',
}

function turnstileResult(code: Exclude<TurnstileCode, 'ok'>): ResultCode {
  switch (code) {
    case 'config':
      return 'config'
    case 'missing_token':
      return 'turnstile_missing'
    case 'timeout':
      return 'turnstile_timeout'
    case 'http':
      return 'turnstile_http'
    case 'bad_json':
      return 'turnstile_bad_json'
    case 'rejected':
      return 'turnstile_rejected'
  }
}

function redirectTo(location: string): Response {
  return new Response(null, {
    status: 303,
    headers: {
      location,
      'cache-control': 'no-store',
    },
  })
}

function turnstileToken(params: URLSearchParams): string {
  const values = params.getAll('cf-turnstile-response')
  if (values.length !== 1) return ''
  return values[0] ?? ''
}

export async function handleContact(
  request: Request,
  env: ContactEnv,
  deps: HandlerDeps = {}
): Promise<Response> {
  const fetchImpl = deps.fetchImpl ?? fetch

  // 1. POST only.
  if (request.method !== 'POST') {
    logResult('method')
    await discardBody(request)
    return redirectTo(ERROR_URL)
  }

  // 2. Origin, and Sec-Fetch-Site when the browser sends it.
  const navigation = isTrustedNavigation(request)
  if (!navigation.ok) {
    logResult(navigation.code)
    await discardBody(request)
    return redirectTo(ERROR_URL)
  }

  // 3. Form body, not multipart or JSON.
  if (!isFormUrlEncoded(request.headers.get('content-type'))) {
    logResult('content_type')
    await discardBody(request)
    return redirectTo(ERROR_URL)
  }

  // 4. At most 16 KiB, from Content-Length and from the bytes read.
  if (!contentLengthAllowed(request.headers.get('content-length'))) {
    logResult('body_size')
    await discardBody(request)
    return redirectTo(ERROR_URL)
  }
  const body = await readBodyLimited(request.body)
  if (!body.ok) {
    logResult(body.code)
    return redirectTo(ERROR_URL)
  }
  const decoded = decodeUtf8(body.bytes)
  if (!decoded.ok) {
    logResult('body_encoding')
    return redirectTo(ERROR_URL)
  }
  const params = new URLSearchParams(decoded.text)

  // 5. Honeypot. Same response as a real success, and nothing is sent.
  if (honeypotTripped(params)) {
    logResult('honeypot')
    return redirectTo(THANKS_URL)
  }

  // 6. Per-IP limit, then the shared limit.
  const ip = clientIp(request)
  if (!ip) {
    logResult('no_ip')
    return redirectTo(ERROR_URL)
  }
  try {
    const ipResult = await env.RATE_LIMIT_IP.limit({ key: ip })
    if (ipResult?.success !== true) {
      logResult('rate_ip')
      return redirectTo(ERROR_URL)
    }
    const globalResult = await env.RATE_LIMIT_GLOBAL.limit({
      key: GLOBAL_RATE_KEY,
    })
    if (globalResult?.success !== true) {
      logResult('rate_global')
      return redirectTo(ERROR_URL)
    }
  } catch {
    logResult('rate_error')
    return redirectTo(ERROR_URL)
  }

  // 7. Turnstile. Fail closed on any uncertainty.
  if (!isUsableSecret(env.TURNSTILE_SECRET_KEY)) {
    logResult('config')
    return redirectTo(ERROR_URL)
  }
  const turnstile = await verifyTurnstile(fetchImpl, {
    secret: env.TURNSTILE_SECRET_KEY,
    token: turnstileToken(params),
    remoteIp: ip,
  })
  if (!turnstile.ok) {
    logResult(turnstileResult(turnstile.code), undefined, turnstile.errors)
    return redirectTo(ERROR_URL)
  }

  // 8. Field checks. The visitor only ever sees the generic redirect.
  const validated = validateContact({
    name: params.get('name') ?? '',
    email: params.get('email') ?? '',
    type: params.get('type') ?? '',
    message: params.get('message') ?? '',
  })
  if (!validated.ok) {
    logResult(VALIDATION_CODES[validated.code])
    return redirectTo(ERROR_URL)
  }

  // 9. Structured send. The recipient is only the secret.
  const from = env.CONTACT_FROM_EMAIL
  const to = env.CONTACT_TO_EMAIL
  if (!isMailbox(from) || to === undefined || !isMailbox(to)) {
    logResult('config')
    return redirectTo(ERROR_URL)
  }
  const message: OutboundMail = {
    to,
    from,
    replyTo: validated.value.email,
    subject: contactSubject(validated.value.type),
    text: contactText(validated.value),
  }
  try {
    await env.EMAIL.send(message)
  } catch (error) {
    logResult('send_fail', readMailErrorCode(error))
    return redirectTo(ERROR_URL)
  }

  logResult('send_ok')
  return redirectTo(THANKS_URL)
}

export default {
  async fetch(request, env) {
    return handleContact(request, env)
  },
} satisfies ExportedHandler<Env>
