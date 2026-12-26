import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {getPlatformProxy,unstable_splitSqlQuery as split} from 'wrangler'
import {account,edit,record,selectAccount,syncNow,preferences} from '../src/sync.js'
import {exchange} from '../server/sync.js'
import {validChange,validValue} from '../shared/sync.js'
import {defaults} from '../src/readingSettings.js'

const hash = 'b'.repeat(64)
const title = {title:'O teste',author:null,size:12,format:'epub',version:1,imported:1}
const change = (key,value,base=0)=>({op:crypto.randomUUID(),key,value,base})
const anchor = (position)=>({position,percent:position/10,textHash:'e'.repeat(64),length:1000,version:1})

test('rejeita campos extras e valores inválidos',()=>{
  for (const data of [{...title,cover:'data:image'}, {...title,format:'zip'}, {...title,size:0}]) {
    assert(!validChange(change('b:'+hash,data)))
  }
  assert(!validChange({...change('b:'+hash,title),user_id:'a'}))
  assert(!validValue('p:'+hash,{...anchor(10),text:'privado'}))
  assert(!validValue('s:text.size',999))
  assert(!validValue('s:layout.align','right'))
  assert(!validValue('r:Nome',{...defaults,html:'x'}))
})

test('D1 local: cursor, contas, repetição, concorrência e remoção',async ()=>{
  const {env:{DB},dispose} = await getPlatformProxy({environment:'local',persist:false,remoteBindings:false,envFiles:[]})
  try {
    for (const file of ['0001_initial_schema','0002_google_auth','0003_sync']) {
      const sql = await readFile(new URL('../migrations/'+file+'.sql',import.meta.url),'utf8')
      await DB.batch(split(sql).map(s=>DB.prepare(s)))
    }
    for (const id of ['a','b']) {
      await DB.prepare('INSERT INTO users(id,name,email,created_at,updated_at) VALUES (?,?,?,1,1)').bind(id,id,id+'@test.test').run()
    }
    const run = (changes=[],cursor=0,owner='a')=>exchange(DB,owner,cursor,changes)
    assert.equal((await run()).rows.length,0)
    const add = change('b:'+hash,title)
    const [first,other] = await Promise.all([run([add]),run([change('b:'+hash,title)])])
    assert.equal(first.answers[0].bookId,other.answers[0].bookId)
    assert.deepEqual((await run([add])).answers,first.answers)
    const book = first.answers[0]
    assert.equal((await run([{...add,value:{...title,title:'Novo'}}])).answers[0].value.title,title.title)
    assert.equal((await run([],0,'b')).rows.length,0)
    assert.equal((await run([change('p:'+hash,anchor(1))],0,'b')).answers.length,0)
    const copy = (await run([add],0,'b')).answers[0]
    assert.notEqual(copy.bookId,book.bookId)
    assert.equal((await run([change('b:'+'a'.repeat(64),title)])).rows.length,2)
    const current = (await run([change('p:'+hash,anchor(850))])).answers[0]
    const back = change('p:'+hash,anchor(100),current.rev)
    const updated = await run([back],current.rev)
    assert.equal(updated.rows[0].value.position,100)
    const stale = await run([change('p:'+hash,anchor(890),current.rev)],updated.cursor)
    assert.equal(stale.answers[0].op,back.op)
    assert.deepEqual(stale.rows,[])
    await run([change('s:text.size',22),change('s:layout.hyphens',false)])
    await run([change('s:appearance.theme','oled'),change('r:Noite',defaults)])
    const prefs = JSON.parse(await DB.prepare('SELECT settings_json FROM preferences WHERE user_id=?').bind('a').first('settings_json'))
    assert.deepEqual(prefs,{text:{size:22},layout:{hyphens:false},appearance:{theme:'oled'}})
    for (let n=0; n<5; n++) {
      await run(Array.from({length:9},(_,i)=>change('r:P'+n+'_'+i,defaults)))
    }
    const page = await run()
    assert.equal(page.rows.length,40)
    assert(page.more)
    const tail = await run([],page.cursor)
    assert(!tail.more)
    assert(tail.rows.every(row=>row.rev>page.cursor))
    const profile = page.rows.find(row=>row.key==='r:Noite')
    assert.deepEqual(profile.value,defaults)
    await run([change('r:Noite',null,profile.rev)])
    const deleted = (await run([change(add.key,null,book.rev)])).answers[0]
    assert.equal(deleted.value,null)
    assert.equal((await run([add])).answers[0].value,null)
    assert.equal((await run([change(add.key,title)])).answers[0].value,null)
    assert.equal((await run([change('p:'+hash,anchor(5),updated.cursor)])).answers[0].op,back.op)
    assert.equal((await run([change(add.key,title,deleted.rev)])).answers[0].bookId,book.bookId)
    assert.deepEqual((await DB.prepare('PRAGMA foreign_key_check').all()).results,[])
  } finally { await dispose() }
})

test('fila por conta: falha após gravação, saída durante o envio e retomada',async t=>{
  const storage = Object.create(null)
  Object.defineProperties(storage,{
    getItem:{value:key=>storage[key] ?? null},
    setItem:{value:(key,value)=>{storage[key]=value}},
    removeItem:{value:key=>{delete storage[key]}},
  })
  const replace = (name,value)=>{
    const prior = Object.getOwnPropertyDescriptor(globalThis,name)
    Object.defineProperty(globalThis,name,{value,configurable:true})
    t.after(()=>{
      if (prior) Object.defineProperty(globalThis,name,prior)
      else Reflect.deleteProperty(globalThis,name)
    })
  }
  replace('localStorage',storage)
  replace('window',new EventTarget())
  replace('navigator',{onLine:true})
  const calls = []
  let finish
  const key = 's:text.size'
  replace('fetch',async (path,{headers,body})=>{
    const owner = headers['X-Lume-Account']
    const {changes} = JSON.parse(body)
    calls.push({path,owner,changes})
    if (calls.length===1) return new Response(null,{status:503})
    if (calls.length===2) await new Promise(resolve=>{finish=resolve})
    return Response.json({cursor:1,more:false,rows:[],answers:changes.map(c=>({...c,rev:1,updatedAt:101}))})
  })
  selectAccount('a')
  try {
    edit(key,18)
    edit(key,22)
    await syncNow()
    assert.equal(calls[0].changes.length,1)
    assert.equal(record(key).pending.value,22)
    const active = syncNow()
    selectAccount('')
    finish()
    await active
    assert.equal(account(),'')
    assert.equal(record(key).value,undefined)
    selectAccount('b')
    assert.equal(preferences('b').settings.text.size,0)
    await syncNow()
    assert.equal(calls[2].owner,'b')
    assert.deepEqual(calls[2].changes,[])
    selectAccount('a')
    await syncNow()
    assert.equal(calls[3].changes[0].op,calls[0].changes[0].op)
    assert.equal(record(key).value,22)
    assert.equal(record(key).pending,undefined)
    edit(key,24)
    replace('fetch',async ()=>new Response(null,{status:401}))
    await syncNow()
    assert.equal(account(),'')
    assert.equal(record(key,'a').pending.value,24)
  } finally { selectAccount('') }
})
