import { getBook, getBooks, getPreferences, importProgress, savePreferences } from './storage'
import { validate } from './readingSettings'

export async function fingerprint(bytes) {
  const hash = await crypto.subtle.digest('SHA-256', bytes)
  return Array.from(new Uint8Array(hash), value => value.toString(16).padStart(2, '0')).join('')
}

// Processa um livro por vez. O JSON contém metadados, sem o texto ou o PDF.
async function identify(id) {
  const book = await getBook(id)
  const pdf = await fingerprint(await book.file.arrayBuffer())
  const text = await fingerprint(new TextEncoder().encode(book.text))
  return { pdf, text, length: book.text.length }
}

export async function exportTransfer() {
  const books = []
  for (const { id, title, progress } of await getBooks()) {
    if (id.startsWith('remote-')) continue
    books.push({ id, title, ...await identify(id), progress })
  }
  const data = { format: 'lume', version: 1, books, preferences: await getPreferences() }
  const blob = new Blob([JSON.stringify(data)], { type: 'application/json' })
  const link = document.createElement('a')
  link.href = URL.createObjectURL(blob)
  link.download = 'lume-progresso.json'
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 30000)
}

function checkSettings(data) {
  const safe = validate(data)
  return Object.entries(safe).every(([group, values]) =>
    Object.entries(values).every(([key, value]) => data?.[group]?.[key] === value))
}

function checkBook(book) {
  const digest = /^[a-f0-9]{64}$/
  if (!book || typeof book.id !== 'string' || typeof book.title !== 'string' ||
      typeof book.pdf !== 'string' || typeof book.text !== 'string' ||
      !digest.test(book.pdf) || !digest.test(book.text) || !Number.isSafeInteger(book.length) || book.length <= 0) return false
  const p = book.progress
  return p === null || (p && Number.isSafeInteger(p.position) && p.position >= 0 && p.position < book.length &&
    Number.isFinite(p.percent) && p.percent >= 0 && p.percent <= 100 &&
    Number.isSafeInteger(p.updatedAt) && p.updatedAt > 0 && p.updatedAt <= Date.now() + 86400000)
}

export async function readTransfer(file) {
  const invalid = new Error('Arquivo de transferência inválido ou de outra versão do Lume.')
  let data
  try {
    data = JSON.parse(await file.text())
  } catch {
    throw invalid
  }
  const prefs = data?.preferences
  if (data?.format !== 'lume' || data.version !== 1 || !Array.isArray(data.books) ||
      !data.books.every(checkBook) || !checkSettings(prefs?.settings) || !Array.isArray(prefs.profiles) ||
      !prefs.profiles.every(p => typeof p?.name === 'string' && p.name.trim() && p.name.length <= 60 &&
        checkSettings(p.settings))) throw invalid
  return data
}

function mergeProfiles(current, incoming) {
  const profiles = [...current]
  for (const profile of incoming) {
    const settings = validate(profile.settings)
    let name = profile.name
    let number = 2
    let existing
    while ((existing = profiles.find(item => item.name === name))) {
      if (JSON.stringify(existing.settings) === JSON.stringify(settings)) break
      name = profile.name.slice(0, 50) + ' (' + number++ + ')'
    }
    if (!existing) profiles.push({ name, settings })
  }
  return profiles
}

export async function restoreTransfer({ books, preferences }) {
  const local = []
  for (const { id,remoteOnly } of await getBooks()) if (!remoteOnly) local.push({ id, ...await identify(id) })
  const missing = []
  const different = []
  let restored = 0
  let preserved = 0
  for (const entry of books) {
    const matches = local.filter(item => item.pdf === entry.pdf)
    const book = matches.find(item => item.id === entry.id) ?? (matches.length === 1 && matches[0])
    if (!matches.length) missing.push(entry.title)
    else if (!book || book.text !== entry.text || book.length !== entry.length) different.push(entry.title)
    else if (entry.progress) {
      if (await importProgress(book.id, entry.progress)) restored++
      else preserved++
    }
  }
  const current = await getPreferences()
  await savePreferences({
    settings: validate(preferences.settings),
    profiles: mergeProfiles(current.profiles, preferences.profiles),
  })
  return [
    'Configurações e perfis importados. Posições recuperadas: ' + restored + '.',
    preserved && 'Posições locais iguais ou mais recentes mantidas: ' + preserved + '.',
    missing.length && 'Adicione os livros originais e importe o JSON novamente: ' + missing.join(', ') + '.',
    different.length && 'Texto diferente ou livro duplicado. Posição não aplicada: ' + different.join(', ') + '.',
  ].filter(Boolean).join(' ')
}
