import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { getPlatformProxy, unstable_dev as startLocal, unstable_splitSqlQuery as splitSQL } from 'wrangler'
import { createAuth } from '../server/auth.js'
import worker from '../server/index.js'

const origin = 'https://lume.luisguibarreto8.workers.dev'
const secrets = {
  BETTER_AUTH_URL:origin, BETTER_AUTH_SECRET:crypto.randomUUID()+crypto.randomUUID(),
  GOOGLE_CLIENT_ID:'test.apps.googleusercontent.com', GOOGLE_CLIENT_SECRET:crypto.randomUUID(),
}

async function migrate(db,name) {
  const source = await readFile(new URL('../migrations/'+name+'.sql',import.meta.url),'utf8')
  await db.batch(splitSQL(source).map(sql=>db.prepare(sql)))
}

function request(env,path,cookie='',method='GET',from=origin) {
  return worker.fetch(new Request(origin+path,{method,headers:{
    cookie,origin:from,'cf-connecting-ip':'192.0.2.1',
  }}),env)
}

async function signIn(env,id) {
  const initial = await request(env,'/api/auth/sign-in/social','','POST')
  assert.equal(initial.status,200,await initial.clone().text())
  const target = new URL((await initial.json()).url)
  assert.equal(target.origin,'https://accounts.google.com')
  assert.equal(target.searchParams.get('redirect_uri'),origin+'/api/auth/callback/google')
  assert.deepEqual(target.searchParams.get('scope').split(' ').sort(),['email','openid','profile'])
  const state = target.searchParams.get('state')
  const cookie = initial.headers.getSetCookie().map(x=>x.split(';')[0]).join('; ')
  // Somente nesta instância de teste, substitui a troca externa de código e perfil.
  const auth = createAuth(env)
  const provider = (await auth.$context).socialProviders.find(p=>p.id==='google')
  provider.validateAuthorizationCode = async () => ({accessToken:'discard',idToken:'discard',refreshToken:'discard'})
  const user = {id,name:id,email:id+'@example.test',emailVerified:true}
  provider.getUserInfo = async () => ({user,data:{...user,sub:id,email_verified:true}})
  const callback = await auth.handler(new Request(origin+'/api/auth/callback/google?code=test&state='+encodeURIComponent(state),{
    headers:{cookie,'cf-connecting-ip':'192.0.2.1'},
  }))
  assert.equal(callback.headers.get('location'),'/?login=ok')
  const session = callback.headers.getSetCookie().find(s=>s.includes('session_token='))
  assert.match(session,/HttpOnly/i)
  assert.match(session,/Secure/i)
  assert.match(session,/SameSite=Lax/i)
  return session.split(';')[0]
}

test('Atualização incremental conserva a biblioteca e os vínculos', async () => {
  const {env:{DB},dispose} = await getPlatformProxy({environment:'local',persist:false,remoteBindings:false,envFiles:[]})
  try {
    await migrate(DB,'0001_initial_schema')
    await DB.prepare("INSERT INTO users VALUES ('old','Ana','ana@example.test',123,456)").run()
    await DB.prepare(`INSERT INTO books(id,user_id,title,format,original_filename,file_size,processing_version,created_at,updated_at)
      VALUES ('b','old','Livro','epub','a.epub',1,2,1,1)`).run()
    await DB.prepare("INSERT INTO preferences VALUES ('old','{}',1)").run()
    await DB.prepare("INSERT INTO reading_profiles VALUES ('p','old','Noite','{}',1,1)").run()
    await DB.prepare(`INSERT INTO reading_progress VALUES ('b','{"position":838}',25,1)`).run()
    await migrate(DB,'0002_google_auth')
    assert.deepEqual(await DB.prepare(`SELECT users.id,users.created_at,users.updated_at,position_json
      FROM users JOIN books ON users.id=books.user_id JOIN reading_progress ON books.id=book_id
      JOIN preferences ON preferences.user_id=users.id JOIN reading_profiles ON reading_profiles.user_id=users.id`).first(),
    {id:'old',created_at:123,updated_at:456,position_json:'{"position":838}'})
    assert.deepEqual((await DB.prepare('PRAGMA foreign_key_check').all()).results,[])
  } finally { await dispose() }
})

test('Google simulado, isolamento, expiração, revogação e saída', async () => {
  const {env:{DB},dispose} = await getPlatformProxy({environment:'local',persist:false,remoteBindings:false,envFiles:[]})
  try {
    let queries = 0
    const env = {...secrets,DB:new Proxy(DB,{get(db,key) {
      if (key === 'prepare') return sql => {
        queries++
        return db.prepare(sql)
      }
      const field = db[key]
      return typeof field === 'function' ? field.bind(db) : field
    }})}
    await migrate(DB,'0001_initial_schema')
    await migrate(DB,'0002_google_auth')
    await migrate(DB,'0003_sync')
    const post = '/api/auth/sign-in/social'
    assert.equal((await request({},'/api/me')).status,401)
    assert.equal((await request({},post,'','POST')).status,503)
    assert.equal((await request(env,post,'','POST','https://evil.test')).status,403)
    assert.equal((await request(env,post+'?callbackURL=https://evil.test','','POST')).status,400)
    assert.equal((await request(env,'/api/auth/sign-out','','POST','https://evil.test')).status,403)
    assert.equal((await request(env,'/api/auth/sign-in/email','','POST')).status,404)
    assert.equal((await request(env,'/api/auth/get-session')).status,404)
    assert.equal((await request(env,'/api/auth/callback/google?error=denied&state=fake')).headers.get('location'),'/?login=error')
    await (await createAuth(env).$context).explicitSchemaCheck()
    queries = 0
    const a = await signIn(env,'alice')
    console.log('Consultas preparadas na primeira entrada simulada',queries)
    const b = await signIn(env,'bruno')
    const me = cookie=>request(env,'/api/me?user_id=other',cookie)
    queries = 0
    const one = await me(a)
    console.log('Consultas preparadas para ler uma sessão',queries)
    assert.equal(one.status,200)
    assert(queries > 0 && queries < 10)
    assert.equal(one.headers.get('cache-control'),'no-store')
    const first = await one.json()
    await DB.prepare('UPDATE session SET updatedAt=?,expiresAt=? WHERE userId=?')
      .bind(new Date(Date.now()-172800000).toISOString(),new Date(Date.now()+86400000).toISOString(),first.id).run()
    const refreshed = await me(a)
    assert.equal(refreshed.status,200)
    assert.match(refreshed.headers.get('set-cookie'),/HttpOnly/i)
    assert.equal(first.email,'alice@example.test')
    assert.deepEqual(Object.keys(first).sort(),['email','id','image','name'])
    const second = await (await me(b)).json()
    assert.equal(second.email,'bruno@example.test')
    assert.notEqual(first.id,second.id)
    const send = (cookie,owner,data,from=origin) => worker.fetch(new Request(origin+'/api/sync',{
      method:'POST',headers:{cookie,origin:from,'X-Lume-Account':owner,'Content-Type':'application/json'},
      body:JSON.stringify(data),
    }),env)
    const peek = {cursor:0,changes:[]}
    assert.equal((await send('',first.id,peek)).status,401)
    assert.equal((await send(a,second.id,peek)).status,409)
    assert.equal((await send(a,first.id,{...peek,user_id:second.id})).status,400)
    assert.equal((await send(a,first.id,peek,'https://evil.test')).status,403)
    assert.equal((await send(a,first.id,{cursor:0,changes:Array(11).fill({})})).status,400)
    assert.equal((await send(a,first.id,{...peek,large:'x'.repeat(50000)})).status,413)
    const set = {op:crypto.randomUUID(),key:'s:text.size',value:21,base:0}
    const sync = await send(a,first.id,{cursor:0,changes:[set]})
    assert.equal(sync.status,200)
    assert.equal(sync.headers.get('cache-control'),'no-store')
    assert.equal((await sync.json()).rows[0].value,21)
    assert.deepEqual((await (await send(b,second.id,peek)).json()).rows,[])
    assert.equal(await DB.prepare('SELECT count(*) AS n FROM account WHERE accessToken IS NOT NULL OR refreshToken IS NOT NULL OR idToken IS NOT NULL').first('n'),0)
    assert.equal((await me(a+'changed')).status,401)
    queries = 0
    assert.equal((await request(env,'/api/auth/sign-out',a,'POST')).status,200)
    console.log('Consultas preparadas na saída',queries)
    assert.equal((await me(a)).status,401)
    assert.equal((await send(a,first.id,peek)).status,401)
    assert.equal((await me(b)).status,200)
    await DB.prepare('UPDATE session SET expiresAt=? WHERE userId=?').bind(new Date(0).toISOString(),second.id).run()
    assert.equal((await me(b)).status,401)
    assert.equal((await send(b,second.id,peek)).status,401)
    const renewed = await signIn(env,'alice')
    assert.equal((await (await me(renewed)).json()).id,first.id)
    await DB.prepare('DELETE FROM session WHERE userId=?').bind(first.id).run()
    assert.equal((await me(renewed)).status,401)
    for (let i=0; i<31; i++) {
      const attempt = await request(env,post,'','POST')
      if (attempt.status === 429) return
      assert.equal(attempt.status,200)
    }
    assert.fail('Limite de entrada ausente')
  } finally { await dispose() }
})

test('Worker executa o início do OAuth em D1 descartável', async () => {
  const state = await mkdtemp(join(tmpdir(),'lume-auth-'))
  try {
    const proxy = await getPlatformProxy({environment:'local',persist:{path:join(state,'v3')},remoteBindings:false,envFiles:[]})
    try {
      await migrate(proxy.env.DB,'0001_initial_schema')
      await migrate(proxy.env.DB,'0002_google_auth')
    } finally { await proxy.dispose() }
    const app = await startLocal('server/index.js',{
      env:'local', local:true, persist:true, persistTo:state, ip:'localhost', port:8787, envFiles:[],
      vars:{...secrets,BETTER_AUTH_URL:'http://localhost:8787'},
      logLevel:'error',
      experimental:{disableExperimentalWarning:true, watch:false, forceLocal:true},
    })
    try {
      const result = await fetch('http://localhost:8787/api/auth/sign-in/social',{
        method:'POST',headers:{origin:'http://localhost:8787',host:'localhost:8787'},
      })
      assert.equal(result.status,200,await result.clone().text())
      assert.equal(new URL((await result.json()).url).searchParams.get('redirect_uri'),
        'http://localhost:8787/api/auth/callback/google')
    } finally { await app.stop() }
  } finally { await rm(state,{recursive:true,force:true,maxRetries:3}) }
})
