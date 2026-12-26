import { accountRoute } from './auth.js'
import { syncRoute } from './sync.js'

function json(body, status = 200, headers = {}) {
  return Response.json(body, {
    status,
    headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', ...headers },
  })
}

export default {
  async fetch(request, env) {
    try {
      const { pathname } = new URL(request.url)
      if (pathname !== '/api' && !pathname.startsWith('/api/')) {
        return await env.ASSETS.fetch(request)
      }
      if (pathname === '/api/me' || pathname.startsWith('/api/auth/')) return await accountRoute(request,env)
      if (pathname === '/api/sync') return await syncRoute(request,env,json)
      if (pathname !== '/api/health') return json({ error: 'not_found' }, 404)
      if (request.method !== 'GET') return json({ error: 'method_not_allowed' }, 405, { Allow: 'GET' })
      if (request.body || Number(request.headers.get('content-length')) > 0) {
        return json({ error: 'body_not_allowed' }, 413)
      }
      return json({ status: 'ok', service: 'lume-api' })
    } catch {
      return json({ error: 'internal_error' }, 500)
    }
  },
}
