import { account, edit, preferences, records, updatePreferences, valueOf, record } from './sync.js'
import { validate } from './readingSettings.js'

function openDatabase() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('lume', 1)
    request.onupgradeneeded = () => {
      for (const name of ['books', 'titles']) {
        request.result.createObjectStore(name, { keyPath: 'id' })
      }
    }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

// Atualiza o catálogo leve e o livro na mesma transação.
async function transaction(mode, run) {
  const db = await openDatabase()
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(['books', 'titles'], mode)
      tx.onabort = () => reject(tx.error)
      try {
        const request = run(tx.objectStore('books'), tx.objectStore('titles'))
        tx.oncomplete = () => resolve(request?.result)
      } catch (error) {
        tx.abort()
        reject(error)
      }
    })
  } finally {
    db.close()
  }
}

// Chaves de livros são strings. A chave composta separa a camada editorial sem migrar a base.
const editorialKey = id => ['editorial',id]

export async function saveBook({ cover, author, warning, blocks, extractionVersion, ...book }) {
  const entry = { id: book.id, owner:book.owner, hash:book.hash, textHash:book.textHash, version:extractionVersion || 1, format: book.format, title: book.title, importedAt: Date.now(), author, cover }
  const store = () => transaction('readwrite', (books, titles) => {
    books.put(book)
    if (blocks) books.put({ id:editorialKey(book.id), blocks, extractionVersion })
    titles.put(entry)
  })
  try {
    await store()
  } catch (error) {
    if (!cover || error?.name !== 'QuotaExceededError') throw error
    entry.cover = null
    await store()
  }
  return { ...entry, extractionVersion, warning }
}

export async function getBook(id) {
  let entry, layer
  const book = await transaction('readonly', (books, titles) => {
    entry = titles.get(id)
    layer = books.get(editorialKey(id))
    return books.get(id)
  })
  if (!book || !entry.result || (entry.result.owner && entry.result.owner !== account())) return null
  const {owner,hash,textHash,version} = entry.result
  const remote = owner && valueOf('b:'+hash,owner)
  const sync = remote ? {owner,hash,textHash,version} : null
  return { owner, sync, format: 'pdf', ...book, blocks:layer.result?.blocks, extractionVersion:layer.result?.extractionVersion ?? 1,
    title: remote?.title ?? entry.result?.title ?? book.title }
}

// Mescla apenas os campos alterados para que a capa não desfaça uma renomeação.
async function updateEntry(id, changes) {
  await transaction('readwrite', (_, titles) => {
    const request = titles.get(id)
    request.onsuccess = () => {
      if (request.result) titles.put({ ...request.result, ...changes })
    }
  })
}

export async function renameBook(book, title) {
  if (book.owner && !book.archived) {
    const value = valueOf('b:'+book.hash,book.owner)
    if (!value) throw new Error('Livro removido da conta.')
    edit('b:'+book.hash,{...value,title},book.owner)
  }
  if (!book.remoteOnly) await updateEntry(book.id,{title})
}

export async function savePreview(id, preview) {
  await updateEntry(id, preview)
}

export async function localTitles() {
  return transaction('readonly',(_,titles)=>titles.getAll())
}

export async function linkBook(id,owner,hash,textHash,version) {
  if (!owner || account() !== owner) throw new Error('Confira a conta.')
  await transaction('readwrite',(_,titles)=>{
    const lookup = titles.get(id)
    lookup.onsuccess = ()=>{
      const item = lookup.result
      if (!item || item.owner || account() !== owner) return titles.transaction.abort()
      titles.put({...item,owner,hash,textHash,version})
    }
  })
}

export async function getBooks() {
  const owner = account()
  let layers
  const titles = await transaction('readonly', (books, catalog) => {
    layers = books.getAllKeys(IDBKeyRange.bound(['editorial'],['editorial',[]]))
    return catalog.getAll()
  })
  const enhanced = new Set(layers.result.map(key => key[1]))
  const books = []
  const catalog = new Map(records(owner).filter(row=>row.key.startsWith('b:') && row.value)
    .map(row=>[row.key.slice(2),row]))
  for (const book of titles) {
    if (book.owner && book.owner !== owner) continue
    const row = book.owner && catalog.get(book.hash)
    const archived = !!book.owner && !row
    const progress = await getProgress(book.id,row && book)
    books.push({format:'pdf',...book,extractionVersion:enhanced.has(book.id) ? 2 : 1,
      archived,progress,...(row ? {title:row.value.title,author:row.value.author,bookId:row.bookId} : {})})
    if (row) catalog.delete(book.hash)
  }
  for (const [hash,{value,bookId}] of catalog) {
    const progress = valueOf('p:'+hash,owner)
    books.push({...value,bookId,id:'remote-'+hash,owner,hash,remoteOnly:true,cover:null,
      importedAt:value.imported,progress:progress && {...progress,updatedAt:0}})
  }
  if (owner !== account()) return getBooks()
  const timestamp = book => book.progress?.updatedAt ?? book.importedAt ?? 0
  return books.sort((a, b) => timestamp(b) - timestamp(a))
}

export async function deleteBook(id) {
  await transaction('readwrite', (books, titles) => {
    books.delete(id)
    books.delete(editorialKey(id))
    titles.delete(id)
  })
  localStorage.removeItem('lume:' + id)
  if (localStorage.getItem('lume:last') === id) localStorage.removeItem('lume:last')
}

export async function saveProgress(id, position, percent, image, sync, length, moved=true) {
  const progress = { position, percent, image, updatedAt: Date.now() }
  localStorage.setItem('lume:' + id, JSON.stringify(progress))
  localStorage.setItem('lume:last', id)
  if (sync && moved && sync.owner === account() && valueOf('b:'+sync.hash)) {
    edit('p:'+sync.hash,{position,percent,image,version:sync.version,textHash:sync.textHash,length},sync.owner,sync)
  }
}

export async function getProgress(id,link) {
  if (link?.owner === account() && link?.hash) {
    const row = record('p:'+link.hash,link.owner)
    if (row.value) return {...row.value,rev:row.rev,updatedAt:row.updatedAt}
  }
  const data = localStorage.getItem('lume:' + id)
  if (!data) return null
  try {
    const value = JSON.parse(data)
    if (Number.isInteger(value?.position) && value.position >= 0 &&
        Number.isFinite(value.updatedAt) && Number.isFinite(value.percent) &&
        value.percent >= 0 && value.percent <= 100) return value
  } catch {
    // Um registro inválido não deve impedir a abertura da biblioteca.
  }
  return null
}

const settingsKey = 'lume:reader-settings:v1'

export async function getPreferences(owner=account()) {
  if (owner) return preferences(owner)
  let data
  try {
    data = JSON.parse(localStorage.getItem(settingsKey))
  } catch {
    // Um registro corrompido não impede a leitura.
  }
  const profiles = Array.isArray(data?.profiles) ? data.profiles
    .filter(item => typeof item?.name === 'string' && item.name.trim())
    .map(item => ({ name: item.name, settings: validate(item.settings) })) : []
  return { settings: validate(data?.settings), profiles }
}

export async function savePreferences(data,owner=account(),previous) {
  if (owner) updatePreferences(owner,previous ?? preferences(owner),data)
  else localStorage.setItem(settingsKey, JSON.stringify(data))
}

// Importar uma posição não é uma nova leitura. Mantém a data original.
export async function importProgress(id, progress) {
  const owner = account()
  const entry = owner && (await localTitles()).find(book=>book.id===id)
  if (entry?.owner && entry.owner !== owner) return false
  const current = await getProgress(id,entry)
  if (current && current.updatedAt >= progress.updatedAt) return false
  const { position, percent, updatedAt } = progress
  if (entry?.owner && account() === owner && valueOf('b:'+entry.hash)) {
    const book = await getBook(id)
    if (!book?.sync) return false
    edit('p:'+entry.hash,{position,percent,version:entry.version,textHash:entry.textHash,length:book.text.length},owner)
  }
  localStorage.setItem('lume:' + id, JSON.stringify({ position, percent, updatedAt }))
  return true
}

// O texto canônico também é a representação anterior. Restaurar remove só a camada editorial.
export async function changeExtraction(book, extraction) {
  await transaction('readwrite', books => {
    const request = books.getKey(book.id)
    request.onsuccess = () => {
      if (!request.result) return
      const id = editorialKey(book.id)
      try {
        if (extraction) books.put({ id, ...extraction })
        else books.delete(id)
      } catch {
        books.transaction.abort()
      }
    }
  })
}

export async function updatePdfText(book, text, textHash) {
  if (book.text === text) return
  await transaction('readwrite', (books,titles) => {
    const source = books.get(book.id)
    const entry = titles.get(book.id)
    entry.onsuccess = () => {
      const item = entry.result
      if (!item || item.owner !== book.owner || (item.owner && item.owner !== account()) ||
          source.result?.text !== book.text || source.result.format === 'epub') {
        return books.transaction.abort()
      }
      books.put({...source.result,text,textHash})
      titles.put({...item,textHash})
    }
  })
  const sync = book.sync
  if (sync && account() === sync.owner) {
    const key = 'p:'+sync.hash
    const progress = valueOf(key,sync.owner)
    if (progress?.textHash === sync.textHash && progress.version === sync.version) {
      edit(key,{...progress,textHash},sync.owner)
    }
  }
}
