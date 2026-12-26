import { createAuth, currentUser } from './auth.js'
import { validChange, validValue } from '../shared/sync.js'

const pageSize = 40
const maxBytes = 48 * 1024

// A revisão é reservada e projetada nas tabelas existentes no mesmo batch D1.
// REPLACE substitui somente a cabeça do índice, nunca um livro ou usuário.
function write(db,owner,{key,op,base,value},now) {
  // A segunda instrução precisa pertencer a ESTA reserva. Um reenvio com o mesmo
  // identificador e conteúdo alterado também deve falhar na comparação de revisão.
  const attempt = op+':'+crypto.randomUUID()
  const kind = key[0]
  const name = key.slice(2)
  const guard = kind === 'p' ? ' AND EXISTS (SELECT 1 FROM books WHERE user_id=?1 AND file_hash=?6 AND removed_at IS NULL)' : ''
  const reserve = db.prepare(`INSERT OR REPLACE INTO sync_heads(owner,field,operation,modified)
    SELECT ?1,?2,?3,?4 WHERE COALESCE((SELECT revision FROM sync_heads WHERE owner=?1 AND field=?2),0)=?5
    AND NOT EXISTS (SELECT 1 FROM sync_heads WHERE owner=?1 AND field=?2 AND substr(operation,1,36)=substr(?3,1,36))`+guard)
    .bind(owner,key,attempt,now,base,...(guard ? [name] : []))
  const accepted = 'EXISTS (SELECT 1 FROM sync_heads WHERE owner=?1 AND field=?2 AND operation=?3)'
  const apply = (sql,...args) => db.prepare(sql).bind(owner,key,attempt,...args)
  const id = crypto.randomUUID()
  let statement
  if (kind === 'b' && !value) {
    statement = apply(`UPDATE books SET removed_at=?4,updated_at=max(created_at,?4)
      WHERE user_id=?1 AND file_hash=?5 AND ${accepted}`,now,name)
  } else if (kind === 'b') {
    statement = apply(`INSERT INTO books(id,user_id,title,author,format,original_filename,file_size,file_hash,
      processing_version,created_at,updated_at)
      SELECT ?4,?1,?5,?6,?7,'original.'||?7,?8,?9,?10,?11,?12 WHERE ${accepted}
      ON CONFLICT(user_id,file_hash) WHERE file_hash IS NOT NULL DO UPDATE SET
      title=excluded.title,author=excluded.author,updated_at=max(books.created_at,excluded.updated_at),removed_at=NULL`,
    id,value.title,value.author,value.format,value.size,name,value.version,Math.min(now,value.imported),now)
  } else if (kind === 'p') {
    statement = apply(`INSERT INTO reading_progress(book_id,position_json,progress_percent,updated_at)
      SELECT id,?4,?5,?6 FROM books WHERE user_id=?1 AND file_hash=?7 AND removed_at IS NULL AND ${accepted}
      ON CONFLICT(book_id) DO UPDATE SET position_json=excluded.position_json,
      progress_percent=excluded.progress_percent,updated_at=excluded.updated_at`,
    JSON.stringify(value),value.percent,now,name)
  } else if (kind === 's') {
    statement = apply(`INSERT INTO preferences(user_id,settings_json,updated_at)
      SELECT ?1,json_set('{}',?4,json(?5)),?6 WHERE ${accepted}
      ON CONFLICT(user_id) DO UPDATE SET settings_json=json_set(preferences.settings_json,?4,json(?5)),updated_at=?6`,
    '$.'+name,JSON.stringify(value),now)
  } else if (value === null) {
    statement = apply(`DELETE FROM reading_profiles WHERE user_id=?1 AND name=?4 AND ${accepted}`,name)
  } else {
    statement = apply(`INSERT INTO reading_profiles(id,user_id,name,settings_json,created_at,updated_at)
      SELECT ?4,?1,?5,?6,?7,?7 WHERE ${accepted}
      ON CONFLICT(user_id,name) DO UPDATE SET settings_json=excluded.settings_json,updated_at=max(created_at,?7)`,
    id,name,JSON.stringify(value),now)
  }
  return [reserve,statement]
}

const select = `SELECT h.field AS key,h.revision AS rev,substr(h.operation,1,36) AS op,h.modified AS updatedAt,
  CASE substr(h.field,1,1)
    WHEN 'b' THEN CASE WHEN b.removed_at IS NULL THEN json_object('title',b.title,'author',b.author,
      'format',b.format,'size',b.file_size,'imported',b.created_at,'version',b.processing_version) END
    WHEN 'p' THEN p.position_json
    WHEN 's' THEN settings.settings_json
    WHEN 'r' THEN profile.settings_json END AS payload, b.id AS bookId
  FROM sync_heads h
  LEFT JOIN books b ON h.owner=b.user_id AND b.file_hash=substr(h.field,3) AND b.file_hash IS NOT NULL
  LEFT JOIN reading_progress p ON b.id=p.book_id
  LEFT JOIN preferences settings ON settings.user_id=h.owner AND substr(h.field,1,2)='s:'
  LEFT JOIN reading_profiles profile ON profile.user_id=h.owner AND profile.name=substr(h.field,3)
  WHERE h.owner=? AND `

function decode({payload,...row}) {
  let value = JSON.parse(payload)
  if (row.key.startsWith('s:')) {
    const [group,name] = row.key.slice(2).split('.')
    value = value[group][name]
  }
  if (!validValue(row.key,value)) throw new Error('invalid_record')
  return {...row,value}
}

export async function exchange(db,owner,cursor,changes) {
  const now = Date.now()
  const statements = changes.flatMap(change=>write(db,owner,change,now))
  if (changes.length) {
    const slots = changes.map(()=>'?').join(',')
    statements.push(db.prepare(select+'h.field IN ('+slots+')').bind(owner,...changes.map(c=>c.key)))
  }
  statements.push(db.prepare(select+'h.revision>? ORDER BY h.revision LIMIT ?').bind(owner,cursor,pageSize+1))
  const batch = await db.batch(statements)
  const page = batch.pop().results
  const more = page.length > pageSize
  const rows = page.slice(0,pageSize).map(decode)
  const answers = changes.length ? batch.pop().results.map(decode) : []
  return {rows,answers,more,cursor:rows.at(-1)?.rev ?? cursor}
}

async function read(request) {
  const reader = request.body?.getReader()
  if (!reader) return null
  const bytes = new Uint8Array(maxBytes)
  let size = 0
  while (true) {
    const {done,value} = await reader.read()
    if (done) break
    if (value.length > maxBytes-size) {
      await reader.cancel()
      return null
    }
    bytes.set(value,size)
    size += value.length
  }
  return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes.subarray(0,size)))
}

export async function syncRoute(request,env,json) {
  if (request.method !== 'POST') return json({error:'method_not_allowed'},405,{Allow:'POST'})
  if (request.headers.get('origin') !== env.BETTER_AUTH_URL || new URL(request.url).origin !== env.BETTER_AUTH_URL) {
    return json({error:'forbidden'},403)
  }
  if (!request.headers.get('cookie')) return json({error:'guest'},401)
  if (request.headers.get('content-type')?.split(';')[0] !== 'application/json') return json({error:'json_required'},415)
  const auth = createAuth(env)
  if (!auth) return json({error:'unavailable'},503)
  const {user,headers} = await currentUser(auth,request.headers)
  const reply = (body,status)=>json(body,status,headers)
  if (!user) return reply({error:'guest'},401)
  // Impede que uma troca de cookie em outra aba envie a fila para uma conta diferente.
  if (request.headers.get('x-lume-account') !== user.id) return reply({error:'account_changed'},409)
  let body
  try { body = await read(request) } catch { return reply({error:'invalid_json'},400) }
  if (!body) return reply({error:'body_required_or_large'},413)
  const {changes,cursor} = body
  if (!Number.isSafeInteger(cursor) || cursor < 0 || !Array.isArray(changes) || changes.length > 10 ||
      Object.keys(body).some(k=>!['changes','cursor'].includes(k)) || !changes.every(validChange) ||
      new Set(changes.map(c=>c.key)).size !== changes.length || new Set(changes.map(c=>c.op)).size !== changes.length) {
    return reply({error:'invalid_changes'},400)
  }
  return reply(await exchange(env.DB,user.id,cursor,changes),200)
}
