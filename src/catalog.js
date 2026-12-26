import { edit, record, valueOf } from './sync'
import { getBook, getProgress, linkBook, localTitles } from './storage'
import { fingerprint } from './readingTransfer'

export async function identifyFile(file) {
  if (!crypto.subtle) throw new Error('Abra o Lume por HTTPS ou localhost para identificar o arquivo.')
  return fingerprint(await file.arrayBuffer())
}

export async function identifyText(book) {
  return fingerprint(new TextEncoder().encode(book.text))
}

export async function findLocal(owner,hash) {
  return (await localTitles()).find(title=>title.owner === owner && title.hash === hash)
}

export function addMetadata(owner,entry,file) {
  const key = 'b:'+entry.hash
  if (record(key,owner).value !== undefined) return
  edit(key,{
    title:entry.title.replace(/[\p{Cc}]/gu,' ').trim().slice(0,500) || 'Sem título',
    author:entry.author?.replace(/[\p{Cc}]/gu,' ').trim().slice(0,300) || null,
    format:entry.format || 'pdf',size:file.size,version:entry.version,
    imported:entry.importedAt || Date.now(),
  },owner)
}

export async function associate(entry,owner) {
  const book = await getBook(entry.id)
  if (!book || book.owner) throw new Error('Confira os livros selecionados.')
  const hash = await identifyFile(book.file)
  if (await findLocal(owner,hash)) throw new Error('Este arquivo já está associado. A outra cópia continua local.')
  const textHash = await identifyText(book)
  const version = book.extractionVersion
  const progress = await getProgress(entry.id)
  const link = {hash,textHash,version}
  await linkBook(entry.id,owner,hash,textHash,version)
  addMetadata(owner,{...entry,...link},book.file)
  if (progress && valueOf('b:'+hash,owner)) {
    const key = 'p:'+hash
    const remote = record(key,owner)
    const value = {version,textHash,position:progress.position,percent:progress.percent,image:progress.image,length:book.text.length}
    if (remote.value && remote.value.position !== progress.position) {
      // A associação não deve decidir entre dois históricos de leitura.
      const local = {...progress,textHash,version,length:book.text.length}
      if (!window.confirm('Já existe uma posição na conta ('+remote.value.percent+'%). Usar a posição local ('+local.percent+'%)?')) return
    }
    edit(key,value,owner)
  }
}

export function compatible(progress,book) {
  return progress.textHash === book.sync.textHash && progress.version === book.sync.version &&
    progress.position < book.text.length && progress.length === book.text.length &&
    (progress.image === undefined || book.blocks?.filter(b=>!['header','footer'].includes(b.type))[progress.image]?.type === 'image')
}
