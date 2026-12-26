import { fields, validChange, validValue } from '../shared/sync.js'
import { defaults, validate } from './readingSettings.js'

// Metadados, revisão conhecida e fila ficam no mesmo registro por campo.
// Uma gravação por posição basta, mesmo se a aba fechar antes do debounce.
const activeKey = 'lume:active-account'
export function account() {
  try { return localStorage.getItem(activeKey) || '' }
  catch { return '' }
}
const prefix = owner => 'lume:sync:'+encodeURIComponent(owner)+':'
const fieldKey = (owner,key) => prefix(owner)+key
const read = key => JSON.parse(localStorage.getItem(key) || 'null')
export const record = (key,owner=account()) => read(fieldKey(owner,key)) || {}
export const valueOf = (key,owner=account()) => record(key,owner).value
const save = (owner,key,item) => localStorage.setItem(fieldKey(owner,key),JSON.stringify(item))
const same = (a,b) => JSON.stringify(a) === JSON.stringify(b)
const uuid = () => crypto.randomUUID()
const report = () => window.dispatchEvent(new Event('lume-sync'))
const refresh = () => window.dispatchEvent(new Event('lume-catalog'))
const marker = owner => prefix(owner)+'info'
export const info = (owner=account())=>read(marker(owner)) || {}
export function configure(options) {
  const owner = account()
  if (!owner) return
  localStorage.setItem(marker(owner),JSON.stringify({...info(owner),...options}))
  report()
}

export function records(owner=account()) {
  if (!owner) return []
  const start = prefix(owner)
  return Object.keys(localStorage).filter(id=>id.startsWith(start) && id !== marker(owner))
    .map(id=>({...read(id),key:id.slice(start.length)}))
}

let generation = 0
let controller
let timer
let attempts = 0
let running = false
let again = false
let state = ''
let verified = ''
const status = message => {
  state = message
  report()
}

export function selectAccount(id) {
  if (id !== account()) {
    generation++
    controller?.abort()
    clearTimeout(timer)
    attempts = 0
    if (id) localStorage.setItem(activeKey,id)
    else localStorage.removeItem(activeKey)
    refresh()
  }
  verified = id
  if (id) schedule(0)
  else status('')
}

function schedule(delay=4500) {
  clearTimeout(timer)
  if (!account()) return
  timer = setTimeout(syncNow,delay)
}

export function edit(key,value,owner=account(),reading) {
  if (!owner || owner !== account()) throw new Error('A conta mudou. Reabra a biblioteca.')
  if (!validValue(key,value)) throw new Error('Dados incompatíveis com a conta. Revise o título ou as configurações.')
  const row = record(key,owner)
  if (same(row.value,value)) return
  const op = uuid()
  const next = {...row,value,updatedAt:Date.now(),pending:{key,value,op,base:row.rev || 0}}
  // A biblioteca pode receber uma atualização enquanto o leitor está aberto.
  // Uma posição confirmada por outro dispositivo não foi vista neste leitor.
  if (reading && row.rev && row.rev !== reading.rev && row.op !== reading.lastOp &&
      !row.pending && row.value && divergent(value,row.value)) {
    next.conflict = row
  }
  save(owner,key,next)
  if (reading) {
    reading.rev = row.rev
    reading.lastOp = op
  }
  report()
  const delay = key.startsWith('p:') ? Math.max(4500,(info().last || 0)+45000-Date.now()) : 4500
  schedule(delay)
}

// A resposta pode chegar depois de outra virada de página ou de uma nova aba.
function divergent(a,b) {
  return a.textHash !== b.textHash || a.version !== b.version || a.image !== b.image ||
    Math.abs(a.position-b.position) > 100 || Math.abs(a.percent-b.percent) > 1
}

export function accept(owner,remote) {
  const {key,op,rev,value,updatedAt,bookId} = remote
  if (!validValue(key,value) || !Number.isSafeInteger(rev) || rev < 1) throw new Error('Registro inválido')
  const row = record(key,owner)
  if (rev <= (row.rev || 0)) return
  const next = {rev,op,bookId,value,updatedAt}
  if (row.pending && row.pending.op !== op && !same(row.value,value)) {
    if (row.sending === op) {
      next.pending = {...row.pending,base:rev}
      next.value = row.value
      next.updatedAt = row.updatedAt
    } else if (key.startsWith('p:') && divergent(row.value,value)) {
      next.conflict = remote
      next.value = row.value
      next.updatedAt = row.updatedAt
      next.pending = row.pending
    } else if (key.startsWith('b:') && row.pending.base && value && !row.value) {
      next.pending = {...row.pending,base:rev}
      next.value = null
    }
  }
  save(owner,key,next)
}

export function decide(hash,local) {
  const owner = account()
  const key = 'p:'+hash
  const row = record(key)
  if (!row.conflict) return
  if (local) {
    const {value,updatedAt} = row
    save(owner,key,{...row.conflict,value,updatedAt,pending:{key,value,op:uuid(),base:row.rev}})
  } else save(owner,key,row.conflict)
  refresh()
  schedule(0)
}

export function summary() {
  const list = records()
  const pending = list.filter(row=>row.pending && !row.conflict &&
    (!row.key.startsWith('p:') || valueOf('b:'+row.key.slice(2))))
  return {pending:pending.length,conflicts:list.filter(row=>row.conflict),
    status:!navigator.onLine ? 'Offline' : state || (pending.length ? 'Alterações pendentes' :
      info().last ? 'Sincronizado' : 'Aguardando sincronização')}
}

function prepare(owner) {
  const changes = []
  const keys = records(owner).filter(row=>row.pending && !row.conflict)
  keys.sort((a,b)=>Number(b.key.startsWith('b:'))-Number(a.key.startsWith('b:')))
  for (const row of keys) {
    const {key,pending} = row
    if (key.startsWith('p:') && !valueOf('b:'+key.slice(2),owner)) continue
    if (!validChange(pending)) throw new Error('Operação local inválida')
    const sent = row.inFlight ?? pending
    save(owner,key,{...row,sending:sent.op,inFlight:sent})
    changes.push(sent)
    if (changes.length === 10) break
  }
  return changes
}

async function remote(path,options,version) {
  const abort = new AbortController()
  controller = abort
  const timeout = setTimeout(()=>abort.abort(),18000)
  try {
    const response = await fetch('/api/'+path,{...options,signal:abort.signal,cache:'no-store'})
    if (version !== generation) throw new Error()
    if (response.status === 401 || response.status === 409) {
      selectAccount('')
      if (response.status === 409) setTimeout(syncNow,500)
      status('Sessão encerrada')
      throw new Error()
    }
    if (!response.ok) throw new Error()
    const result = await response.json()
    if (generation !== version) throw new Error()
    return result
  } finally { clearTimeout(timeout) }
}

export async function syncNow() {
  clearTimeout(timer)
  if (running) { again = true; return }
  if (!navigator.onLine) return status('Offline')
  running = true
  const version = generation
  try {
    if (!verified || verified !== account()) {
      const identity = await remote('me',{},version)
      if (!identity?.id || typeof identity.id !== 'string') throw new Error()
      verified = identity.id
      if (account() !== verified) return selectAccount(verified)
    }
    const owner = verified
    status('Sincronizando…')
    for (let i=0; i<12; i++) {
      const cursor = info(owner).cursor || 0
      const changes = prepare(owner)
      const result = await remote('sync',{
        method:'POST',headers:{'Content-Type':'application/json','X-Lume-Account':owner},
        body:JSON.stringify({cursor,changes}),
      },version)
      if (owner !== account() || !Array.isArray(result.answers) || !Array.isArray(result.rows) ||
          !Number.isSafeInteger(result.cursor) || result.cursor < cursor) throw new Error()
      for (const item of [...result.answers,...result.rows]) accept(owner,item)
      configure({cursor:Math.max(info().cursor || 0,result.cursor),last:Date.now()})
      if (changes.length || result.rows.length) refresh()
      attempts = 0
      if (!result.more && !changes.length) break
      if (!result.more && !summary().pending) break
      if (i === 11) schedule(3000)
    }
    status('')
  } catch {
    if (version === generation) {
      status(navigator.onLine ? 'Sincronização indisponível' : 'Offline')
      if (account() && navigator.onLine) schedule(Math.min(300000,5000*2**attempts++))
    }
  } finally {
    running = false
    if (again) { again = false; schedule(300) }
  }
}

export function startSync() {
  function resume() {
    if (!document.hidden && (account() || !verified)) scheduleCheck()
  }
  function scheduleCheck() {
    clearTimeout(timer)
    timer = setTimeout(syncNow,300)
  }
  function changed(event) {
    if (event.key === activeKey) {
      generation++
      verified = ''
      controller?.abort()
      refresh()
      if (account()) resume()
      else clearTimeout(timer)
    } else if (account() && event.key?.startsWith(prefix(account()))) {
      refresh()
      report()
    }
  }
  window.addEventListener('storage',changed)
  window.addEventListener('online',resume)
  window.addEventListener('offline',report)
  document.addEventListener('visibilitychange',resume)
  resume()
}

export function preferences(owner,guest) {
  if (!owner) return guest
  const settings = structuredClone(defaults)
  const profiles = []
  for (const {key,value} of records(owner)) {
    if (!validValue(key,value)) continue
    if (key.startsWith('r:') && value) profiles.push({name:key.slice(2),settings:validate(value)})
    if (key.startsWith('s:')) {
      const [group,field] = key.slice(2).split('.')
      settings[group][field] = value
    }
  }
  return {settings:validate(settings),profiles}
}

export function updatePreferences(owner,previous,next) {
  const safe = validate(next.settings)
  for (const field of fields) {
    const [group,name] = field.split('.')
    if (previous?.settings[group][name] !== safe[group][name]) edit('s:'+field,safe[group][name],owner)
  }
  const profiles = new Map(previous?.profiles.map(p=>[p.name,p.settings]))
  for (const {name,settings} of next.profiles) {
    if (!same(profiles.get(name),settings)) edit('r:'+name,validate(settings),owner)
    profiles.delete(name)
  }
  for (const name of profiles.keys()) edit('r:'+name,null,owner)
}
