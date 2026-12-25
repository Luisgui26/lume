import { betterAuth } from 'better-auth'

const production = 'https://lume.luisguibarreto8.workers.dev'
const local = 'http://localhost:8787'
const failure = '/?login=error'
const googleCallback = '/api/auth/callback/google'

export function createAuth(env) {
  const baseURL = env.BETTER_AUTH_URL
  if (![production,local].includes(baseURL) || !env.DB || !env.GOOGLE_CLIENT_ID ||
      !env.GOOGLE_CLIENT_SECRET || !(env.BETTER_AUTH_SECRET?.length >= 32)) return null

  const timestamps = {type:'number',input:false,returned:false,defaultValue:Date.now}
  return betterAuth({
    baseURL,
    trustedOrigins:[baseURL],
    secret:env.BETTER_AUTH_SECRET,
    database:env.DB,
    telemetry:{enabled:false},
    logger:{disabled:true},
    socialProviders:{google:{
      clientId:env.GOOGLE_CLIENT_ID,
      clientSecret:env.GOOGLE_CLIENT_SECRET,
      prompt:'select_account',
      includeGrantedScopes:false,
    }},
    user:{
      modelName:'users',
      fields:{createdAt:'auth_created',updatedAt:'auth_updated'},
      additionalFields:{created_at:timestamps,updated_at:timestamps},
    },
    account:{accountLinking:{enabled:false},updateAccountOnSignIn:false},
    databaseHooks:{
      user:{
        create:{before:async user => user.emailVerified ? {data:user} : false},
        update:{before:async user => ({data:{...user,updated_at:Date.now()}})},
      },
      account:{create:{before:async () => ({data:{
        accessToken:null,refreshToken:null,idToken:null,accessTokenExpiresAt:null,
        refreshTokenExpiresAt:null,scope:null,
      }})}},
      session:{create:{before:async () => ({data:{ipAddress:null,userAgent:null}})}},
    },
    session:{expiresIn:604800,updateAge:86400,cookieCache:{enabled:false}},
    advanced:{
      // Validamos as migrations no simulador e no workerd antes de publicar.
      database:{validateSchema:false},
      useSecureCookies:baseURL === production,
      defaultCookieAttributes:{httpOnly:true,sameSite:'lax',path:'/'},
      ipAddress:{ipAddressHeaders:['cf-connecting-ip']},
    },
    rateLimit:{enabled:true,storage:'database',window:60,max:30},
    onAPIError:{errorURL:baseURL+failure},
  })
}

// Consultar o D1 em cada operação privada. O cliente nunca escolhe o proprietário.
export async function currentUser(auth, headers) {
  const result = await auth.api.getSession({headers,returnHeaders:true})
  const user = result.response?.user
  return {headers:result.headers,user:user && {
    id:user.id,name:user.name,email:user.email,image:user.image,
  }}
}

function response(body,status,headers) {
  const result = new Headers(headers)
  result.set('Cache-Control','no-store')
  result.set('X-Content-Type-Options','nosniff')
  result.set('Referrer-Policy','no-referrer')
  return Response.json(body,{status,headers:result})
}

export async function accountRoute(request,env) {
  const url = new URL(request.url)
  const callback = url.pathname === googleCallback
  const me = url.pathname === '/api/me'
  const login = url.pathname === '/api/auth/sign-in/social'
  if (!callback && !me && !login && url.pathname !== '/api/auth/sign-out') {
    return response({error:'not_found'},404)
  }
  const method = callback || me ? 'GET' : 'POST'
  if (request.method !== method) return response({error:'method_not_allowed'},405,{Allow:method})
  if (me && !request.headers.get('cookie')) return response({error:'guest'},401)
  const failed = () => response({error:'auth_unavailable'},503)
  const redirectError = () => new Response(null,{status:302,headers:{
    Location:failure,'Cache-Control':'no-store','Referrer-Policy':'no-referrer',
  }})
  try {
    if (url.origin !== env.BETTER_AUTH_URL) return callback ? redirectError() : failed()
    if (method === 'POST') {
      if (request.headers.get('origin') !== url.origin) return response({error:'forbidden'},403)
      // Entrada fixa. Evita callbacks, escopos e tokens fornecidos pelo cliente.
      if (Number(request.headers.get('content-length')) > 0 ||
          (request.body && !(await request.body.getReader().read()).done)) {
        return response({error:'body_not_allowed'},413)
      }
      if (url.search) return response({error:'invalid_request'},400)
    }
    const auth = createAuth(env)
    if (!auth) return callback ? redirectError() : failed()
    if (me) {
      const {user,headers} = await currentUser(auth,request.headers)
      return user ? response(user,200,headers) : response({error:'guest'},401,headers)
    }

    let input = request
    if (!callback) {
      const headers = new Headers(request.headers)
      headers.delete('content-length')
      headers.set('content-type','application/json')
      input = new Request(url,{method,headers,body:JSON.stringify(login ? {
        provider:'google',callbackURL:'/?login=ok',errorCallbackURL:failure,disableRedirect:true,
      } : {})})
    }
    const result = await auth.handler(input)
    const headers = new Headers(result.headers)
    headers.set('Cache-Control','no-store')
    headers.set('Referrer-Policy','no-referrer')
    if (callback) {
      const location = headers.get('location')
      if (!location || new URL(location,url).href !== url.origin+'/?login=ok') return redirectError()
      return new Response(null,{status:result.status,headers})
    }
    if (!result.ok) return response({error:'auth_failed'},result.status >= 400 ? result.status : 503,
      result.status === 429 ? {'Retry-After':headers.get('x-retry-after') || '60'} : {})
    if (!login) return response({success:true},200,headers)
    const target = new URL((await result.json()).url)
    if (target.origin !== 'https://accounts.google.com') return failed()
    return response({url:target.href},200,headers)
  } catch {
    return callback ? redirectError() : failed()
  }
}
