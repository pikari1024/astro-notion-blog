// Pages Function for POST /api/contact only. Other methods get 405.
// public/_routes.json includes /* so the root middleware can redirect the
// production pages.dev host; static assets are excluded. This function still
// only handles /api/contact.
// The CONTACT service binding is not in this repo. Add it in the Pages project
// settings (Settings → Functions → Service bindings): variable name CONTACT,
// service biliotech-contact. Without that binding every submission fails closed.

const ERROR_URL = 'https://biliotech.com/contact/?error=1'

interface ContactBinding {
  fetch(request: Request): Promise<Response>
}

interface ContactContext {
  request: Request
  env: {
    CONTACT?: ContactBinding
  }
}

function redirectError(): Response {
  return new Response(null, {
    status: 303,
    headers: {
      location: ERROR_URL,
      'cache-control': 'no-store',
    },
  })
}

export async function onRequest(context: ContactContext): Promise<Response> {
  if (context.request.method !== 'POST') {
    return new Response(null, {
      status: 405,
      headers: {
        allow: 'POST',
        'cache-control': 'no-store',
      },
    })
  }

  const contact = context.env.CONTACT
  if (!contact) {
    console.log(JSON.stringify({ result: 'binding' }))
    return redirectError()
  }
  try {
    return await contact.fetch(context.request)
  } catch {
    console.log(JSON.stringify({ result: 'upstream' }))
    return redirectError()
  }
}
