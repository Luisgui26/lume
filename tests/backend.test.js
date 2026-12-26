import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { getPlatformProxy, unstable_dev as startLocal, unstable_splitSqlQuery as splitSQL } from 'wrangler'
import worker from '../server/index.js'
import { bookKeys, storageStatus } from '../server/storage.js'

test('Worker local separa API, assets e navegações da SPA', async () => {
  const app = await startLocal('server/index.js',{
    env:'local', local:true, persist:false, port:0, envFiles:[],
    experimental:{disableExperimentalWarning:true, watch:false, forceLocal:true},
  })
  try {
    const get = path => fetch('http://127.0.0.1:' + app.port + path, {
      headers:{accept:'text/html', 'sec-fetch-mode':'navigate'},
    })
    assert.deepEqual(await (await get('/api/health')).json(),{status:'ok',service:'lume-api'})
    assert.equal((await get('/api/me')).status,401)
    assert.equal((await get('/api/sync')).status,405)
    assert.equal((await get('/api/auth/migrate')).status,404)
    for (const path of ['/api','/api/users']) {
      const response = await get(path)
      assert.equal(response.status,404)
      assert.deepEqual(await response.json(),{error:'not_found'})
    }
    const home = await (await get('/')).text()
    assert.match(home,/id="root"/)
    assert.equal(await (await get('/leitor')).text(),home)
    assert.equal((await (await get('/manifest.webmanifest')).json()).scope,'/')
    assert.match(await (await get('/sw.js')).text(),/lume-shell-/)
  } finally {
    await app.stop()
  }
})

test('API pública mínima e sem cache', async () => {
  const request = (path, method = 'GET') => worker.fetch(new Request('https://local.test' + path, {method}), {})
  const health = await request('/api/health')
  assert.equal(health.status, 200)
  assert.deepEqual(await health.json(), {status:'ok', service:'lume-api'})
  for (const path of ['/api','/api/','/api/users','/api/books','/api/progress','/api/bucket','/api/health/']) {
    for (const method of ['GET','POST','DELETE']) {
      const result = await request(path, method)
      assert.equal(result.status, 404)
      assert.equal(result.headers.get('cache-control'), 'no-store')
      assert.deepEqual(await result.json(), {error:'not_found'})
    }
  }
  const wrong = await request('/api/health','POST')
  assert.equal(wrong.status,405)
  assert.equal(wrong.headers.get('allow'),'GET')
  assert.equal(wrong.headers.get('access-control-allow-origin'),null)
  assert.equal((await worker.fetch({url:'https://local.test/api/health', method:'GET', body:{}},{})).status,413)
  const failure = await worker.fetch({url:'sensitive'}, {})
  assert.equal(failure.status,500)
  assert.deepEqual(await failure.json(),{error:'internal_error'})
})

async function checkDatabase(db) {
  const sql = await readFile(new URL('../migrations/0001_initial_schema.sql', import.meta.url),'utf8')
  await db.batch(splitSQL(sql).map(statement => db.prepare(statement)))
  const tables = await db.prepare("SELECT name FROM sqlite_schema WHERE type='table'").all()
  for (const name of ['users','books','preferences','reading_progress','reading_profiles']) {
    assert(tables.results.some(row => row.name === name))
  }
  const run = (sql,...args) => db.prepare(sql).bind(...args).run()
  const user = (id,email) => run('INSERT INTO users VALUES (?, ?, ?, 1, 1)',id,id,email)
  await user('u1','a@example.test')
  await user('u2','b@example.test')
  await assert.rejects(user('u3','A@example.test'),/UNIQUE/)
  const book = (id,owner,format,key=null) => run(
    `INSERT INTO books (id,user_id,local_id,title,format,original_filename,file_size,file_hash,
      storage_key,processing_version,created_at,updated_at) VALUES (?,?,'local','Teste',?,'example',1,?,?,2,1,1)`,
    id,owner,format,'a'.repeat(64),key)
  await book('b1','u1','pdf', bookKeys('u1','b1','pdf').original)
  await book('b2','u2','epub')
  const remoteKeys = await db.prepare(
    'SELECT storage_key, cover_key, content_key FROM books WHERE user_id=? AND file_hash=?'
  ).bind('u2','a'.repeat(64)).all()
  assert.deepEqual(remoteKeys.results,[{storage_key:null,cover_key:null,content_key:null}])
  await assert.rejects(book('b3','absent','pdf'),/FOREIGN KEY/)
  await assert.rejects(book('b3','u1','pdf'),/UNIQUE/)
  await assert.rejects(run('UPDATE books SET format=? WHERE id=?','zip','b2'),/CHECK/)
  await assert.rejects(run('UPDATE books SET storage_key=? WHERE id=?',bookKeys('u1','b2','epub').original,'b2'),/CHECK/)
  const mine = await db.prepare('SELECT id FROM books WHERE user_id=?').bind('u1').all()
  assert.deepEqual(mine.results,[{id:'b1'}])
  const progress = (id,json,percent) => run('INSERT INTO reading_progress VALUES (?,?,?,1)',id,json,percent)
  await progress('b1','{"position":838,"image":4}',30)
  await assert.rejects(progress('b1','{"position":0}',0),/UNIQUE/)
  await assert.rejects(progress('b2','{"page":1}',2),/CHECK/)
  await assert.rejects(progress('b2','{"position":1}',101),/CHECK/)
  await assert.rejects(progress('missing','{"position":0}',0),/FOREIGN KEY/)
  await run('INSERT INTO preferences VALUES (?, ?, 1)','u1','{"layout":{}}')
  await assert.rejects(run('INSERT INTO preferences VALUES (?, ?, 1)','u2','[]'),/CHECK/)
  const profile = id => run("INSERT INTO reading_profiles VALUES (?, 'u1', 'Noite', '{}', 1, 1)",id)
  await profile('p1')
  await assert.rejects(profile('p2'),/UNIQUE/)
  await assert.rejects(run('DELETE FROM users WHERE id=?','u1'),/FOREIGN KEY/)
  await run('DELETE FROM books WHERE user_id=? AND id=?','u1','b1')
  assert.equal(await db.prepare('SELECT * FROM reading_progress').first(),null)
  await progress('b2','{"position":42}',20)
  assert.equal(await db.prepare('SELECT position_json FROM reading_progress WHERE book_id=?').bind('b2').first('position_json'),'{"position":42}')
}

async function checkStorage(bucket) {
  for (const id of ['..','a/b','a%2Fb','',null]) assert.throws(()=>bookKeys('u1',id,'pdf'))
  assert.throws(()=>bookKeys('u1','b1','../x'))
  const key = bookKeys('u1','b1','epub').content
  assert.equal(key,'users/u1/books/b1/content.json')
  assert.equal(await bucket.get(key),null)
  await bucket.put(key,'{"test":true}')
  assert.deepEqual(await (await bucket.get(key)).json(),{test:true})
  await bucket.delete(key)
  assert.equal(await bucket.head(key),null)
}

test('Armazenamento desativado não toca no bucket nem interfere na API', async () => {
  let calls = 0
  const env = {BOOKS_BUCKET:{head:async () => { calls++; throw new Error('offline') }}}
  assert.equal(await storageStatus({}),'disabled')
  assert.equal(await storageStatus(env),'disabled')
  assert.equal((await worker.fetch(new Request('https://local.test/api/health'),env)).status,200)
  assert.equal(calls,0)
  assert.equal(await storageStatus({REMOTE_STORAGE_ENABLED:'true'}),'unavailable')
  assert.equal(await storageStatus({...env,REMOTE_STORAGE_ENABLED:'true'}),'unavailable')
  assert.equal(calls,1)
})

test('D1 local sem R2', async () => {
  const {env,dispose} = await getPlatformProxy({
    environment:'local', persist:false, remoteBindings:false, envFiles:[],
  })
  try {
    assert.equal(env.BOOKS_BUCKET,undefined)
    await checkDatabase(env.DB)
  } finally {
    await dispose()
  }
})

test('Simulador isolado do R2 e chaves privadas', async () => {
  const {env,dispose} = await getPlatformProxy({
    environment:'storage_test', persist:false, remoteBindings:false, envFiles:[],
  })
  try {
    assert.equal(await storageStatus(env),'disabled')
    assert.equal(await storageStatus({REMOTE_STORAGE_ENABLED:'true',BOOKS_BUCKET:env.BOOKS_BUCKET}),'available')
    await checkStorage(env.BOOKS_BUCKET)
  } finally {
    await dispose()
  }
})
