// Redirect only the production Pages hostname to the canonical site.
// Preview hosts (hash.astro-notion-blog202502.pages.dev or
// branch.astro-notion-blog202502.pages.dev) are left alone so preview
// deployments stay usable. Path and query are preserved; the fragment is
// never sent to the server.
//
// _redirects cannot match on Host, so this runs as root middleware.
// public/_routes.json therefore includes /* (static assets are excluded)
// so this function can see HTML and /api/* requests. When the host is
// biliotech.com, we call next() and static responses still get _headers.

const CANONICAL_ORIGIN = 'https://biliotech.com'
const PAGES_DEV_PRODUCTION_HOST = 'astro-notion-blog202502.pages.dev'

export async function onRequest(context: {
  request: Request
  next: () => Promise<Response>
}): Promise<Response> {
  const url = new URL(context.request.url)
  if (url.hostname === PAGES_DEV_PRODUCTION_HOST) {
    return new Response(null, {
      status: 301,
      headers: {
        location: `${CANONICAL_ORIGIN}${url.pathname}${url.search}`,
        'cache-control': 'no-store',
      },
    })
  }
  return context.next()
}
