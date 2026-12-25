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
  const entry = { id: book.id, format: book.format, title: book.title, importedAt: Date.now(), author, cover }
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
  return book && { format: 'pdf', ...book, blocks:layer.result?.blocks, extractionVersion:layer.result?.extractionVersion ?? 1,
    title: entry.result?.title ?? book.title }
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

export async function renameBook(id, title) {
  await updateEntry(id, { title })
}

export async function savePreview(id, preview) {
  await updateEntry(id, preview)
}

export async function getBooks() {
  let layers
  const titles = await transaction('readonly', (books, catalog) => {
    layers = books.getAllKeys(IDBKeyRange.bound(['editorial'],['editorial',[]]))
    return catalog.getAll()
  })
  const enhanced = new Set(layers.result.map(key => key[1]))
  const books = await Promise.all(titles.map(async book => ({
    format:'pdf', ...book, extractionVersion:enhanced.has(book.id) ? 2 : 1, progress: await getProgress(book.id),
  })))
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

export async function saveProgress(id, position, percent, image) {
  const progress = { position, percent, image, updatedAt: Date.now() }
  localStorage.setItem('lume:' + id, JSON.stringify(progress))
  localStorage.setItem('lume:last', id)
}

export async function getProgress(id) {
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

export async function getPreferences() {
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

export async function savePreferences(preferences) {
  localStorage.setItem(settingsKey, JSON.stringify(preferences))
}

// Importar uma posição não é uma nova leitura. Mantém a data original.
export async function importProgress(id, progress) {
  const current = await getProgress(id)
  if (current && current.updatedAt >= progress.updatedAt) return false
  const { position, percent, updatedAt } = progress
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
