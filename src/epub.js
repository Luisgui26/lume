import { BlobReader, ZipReader } from '@zip.js/zip.js/lib/zip-core-native.js'
import { documentFlow } from './epubFlow.js'

const MiB = 1024 ** 2
const large = 'EPUB grande demais para processar neste dispositivo.'
const corrupt = 'EPUB inválido ou corrompido. Verifique o arquivo.'
const protectedBook = 'EPUB protegido por DRM ou criptografia não suportada.'
class BookError extends Error {}

const all = (node, tag) => Array.from(node?.getElementsByTagNameNS('*', tag) ?? [])
const first = (node, tag) => node?.getElementsByTagNameNS('*', tag)[0]
const value = node => node?.textContent.trim()
const has = (node, prop) => node?.getAttribute('properties')?.split(/\s+/).includes(prop)

// Nunca requisita a URL. Mantém o fragmento separado do caminho decodificado.
function resolve(base, href) {
  if (!href?.trim() || href.length > 4096 || /^(?:[a-z][\w+.-]*:|\/\/)|\\/i.test(href.trim()) || Array.from(href).some(c => c.charCodeAt(0) < 32)) return
  try {
    const url = new URL(href, 'https://book.invalid/' + base.split('/').map(encodeURIComponent).join('/'))
    if (url.origin !== 'https://book.invalid') return
    return { path:decodeURIComponent(url.pathname.slice(1)), fragment:decodeURIComponent(url.hash.slice(1)) }
  } catch { return undefined }
}

function parse(source) {
  if (/<!ENTITY/i.test(source)) throw new BookError('EPUB com entidades XML incompatíveis.')
  // XHTML antigo usa entidades nomeadas. Decodifica apenas nomes isolados.
  const parser = new DOMParser()
  const entities = new Map()
  const normalized = source.replace(/&([a-zA-Z][a-zA-Z0-9]{1,30});/g, token => {
    if (!entities.has(token)) {
      if (entities.size > 512) throw new BookError(large)
      const decoded = parser.parseFromString(token,'text/html').body.textContent
      entities.set(token,Array.from(decoded,c => '&#'+c.codePointAt(0)+';').join(''))
    }
    return entities.get(token)
  })
  const xml = parser.parseFromString(normalized,'application/xml')
  if (first(xml,'parsererror')) throw new BookError('EPUB com XML ou XHTML inválido.')
  return xml
}

// Apenas geometria estática. Não leva CSS, URLs ou eventos para o Blob.
function vector(node) {
  const doc = document.implementation.createDocument('http://www.w3.org/2000/svg','svg')
  function copy(from, to, depth) {
    if (depth > 64) throw new BookError(large)
    for (const {name,value} of from.attributes) {
      if (/^(viewBox|width|height|x[12]?|y[12]?|r|rx|ry|cx|cy|points|d|transform|opacity|stroke-width|fill-rule|font-size|text-anchor)$/.test(name) ||
        (/^(fill|stroke)$/.test(name) && /^(#[\da-f]+|[a-z]+|rgba?\([\d., %]+\))$/i.test(value))) to.setAttribute(name,value)
    }
    for (const child of from.children) {
      if (!/^(g|path|circle|rect|ellipse|line|polygon|polyline|text)$/.test(child.localName)) continue
      const el = doc.createElementNS(doc.documentElement.namespaceURI,child.localName)
      to.append(el)
      if (child.localName === 'text') el.textContent = child.textContent
      else copy(child,el,depth+1)
    }
  }
  copy(node,doc.documentElement,0)
  if (!doc.querySelector('path,circle,rect,ellipse,line,polygon,polyline,text')) return
  return new Blob([new XMLSerializer().serializeToString(doc)],{type:'image/svg+xml'})
}

async function dimensions(blob) {
  const url = URL.createObjectURL(blob)
  try {
    const img = new Image()
    img.src = url
    await img.decode()
    if (!img.naturalWidth || !img.naturalHeight || img.naturalWidth*img.naturalHeight > 32000000) return
    return {blob,width:img.naturalWidth,height:img.naturalHeight}
  } finally { URL.revokeObjectURL(url) }
}

export async function extractBook(file, report = () => {}) {
  if (file.size > 100*MiB) throw new BookError(large)
  const zip = new ZipReader(new BlobReader(file), { useWebWorkers:false, checkCrc32:true })
  try {
    const entries = new Map()
    let size = 0
    for await (const item of zip.getEntriesGenerator()) {
      if (item.directory) continue
      if (item.filename.length > 4096) throw new BookError(large)
      size += item.uncompressedSize
      if (size > 200*MiB || entries.size >= 6000 || item.uncompressedSize > 32*MiB) throw new BookError(large)
      if (item.encrypted) throw new BookError(protectedBook)
      if (entries.has(item.filename)) throw new BookError(corrupt)
      entries.set(item.filename,item)
    }
    return await processBook(file,entries,report)
  } catch (error) {
    if (error instanceof BookError) throw error
    throw new BookError(corrupt)
  } finally { await zip.close() }
}

// Confere também os bytes produzidos, mesmo se o diretório ZIP mentir sobre o tamanho.
async function unpack(entry,type) {
  let remaining = entry.uncompressedSize
  const parts = []
  await entry.getData(new WritableStream({
    write(chunk) {
      remaining -= chunk.byteLength
      if (remaining < 0) throw new BookError(large)
      parts.push(chunk)
    },
  }))
  if (remaining) throw new BookError(corrupt)
  return new Blob(parts,{type})
}

async function processBook(file, entries, report) {
  let remaining = 32*MiB
  async function xml(path) {
    const entry = entries.get(path)
    if (!entry) throw new BookError('EPUB inválido. Falta um documento interno obrigatório.')
    remaining -= entry.uncompressedSize
    if (remaining < 0 || entry.uncompressedSize > 8*MiB) throw new BookError(large)
    return parse(await (await unpack(entry)).text())
  }
  const mime = entries.get('mimetype')
  if (mime && (mime.uncompressedSize > 64 || (await (await unpack(mime)).text()).trim() !== 'application/epub+zip')) throw new BookError(corrupt)
  const container = await xml('META-INF/container.xml')
  const root = first(container,'rootfile')?.getAttribute('full-path')
  const path = entries.has(root) ? root : resolve('',root)?.path
  if (entries.has('META-INF/encryption.xml')) {
    const encryption = await xml('META-INF/encryption.xml')
    for (const data of all(encryption,'EncryptedData')) {
      const method = first(data,'EncryptionMethod')?.getAttribute('Algorithm')
      if (!['http://www.idpf.org/2008/embedding','http://ns.adobe.com/pdf/enc#RC'].includes(method)) throw new BookError(protectedBook)
    }
  }
  const opf = await xml(path)
  const meta = first(opf,'metadata')
  const tags = all(meta,'meta')
  const spine = first(opf,'spine')
  const refs = all(spine,'itemref')
  if (refs.length > 3000) throw new BookError(large)
  if (!refs.length || !first(opf,'manifest')) throw new BookError('Estrutura do EPUB incompatível. Ordem de leitura ausente.')
  if (tags.some(t => t.getAttribute('property') === 'rendition:layout' && value(t) === 'pre-paginated') ||
      refs.some(t => has(t,'rendition:layout-pre-paginated'))) throw new BookError('EPUB de layout fixo ainda não suportado.')

  const metadata = {}
  for (const key of ['title','language','identifier','publisher','date','description']) {
    const content = value(first(meta,key))
    if (content) metadata[key] = content
  }
  const author = all(meta,'creator').map(value).filter(Boolean).join(', ')
  if (author) metadata.author = author
  const manifest = new Map()
  const types = new Map()
  let coverPath, nav
  for (const item of all(first(opf,'manifest'),'item')) {
    const src = resolve(path,item.getAttribute('href'))?.path
    if (!src) continue
    manifest.set(item.id,src)
    types.set(src,item.getAttribute('media-type'))
    if (has(item,'cover-image')) coverPath = src
    if (has(item,'nav')) nav = src
  }
  coverPath ??= manifest.get(tags.find(t => t.getAttribute('name') === 'cover')?.getAttribute('content'))
  const guide = all(opf,'reference').find(t => t.getAttribute('type') === 'cover')
  coverPath ??= resolve(path,guide?.getAttribute('href'))?.path

  const images = new Map()
  let warning
  async function image(src, inline) {
    if (!inline && images.has(src)) return images.get(src)
    let result
    try {
      const type = types.get(src)
      let blob
      if (inline || type === 'image/svg+xml') blob = vector(inline || (await xml(src)).documentElement)
      else if (/^image\/(jpeg|png|webp|gif)$/.test(type)) blob = await unpack(entries.get(src),type)
      if (blob) result = await dimensions(blob)
    } catch { /* Uma ilustração inválida não invalida o texto. */ }
    if (!result) warning = 'Livro importado. Algumas imagens estão ausentes ou são incompatíveis.'
    if (!inline) images.set(src,result)
    return result
  }

  const flow = documentFlow(resolve,image,() => { throw new BookError(large) })
  const ncx = manifest.get(spine.getAttribute('toc')) ?? [...types].find(([,type]) => type === 'application/x-dtbncx+xml')?.[0]
  for (const src of [nav,ncx]) {
    if (!src) continue
    try {
      if (flow.navigation(await xml(src),src,src !== nav)) break
    } catch { warning = 'Livro importado com sumário incompleto.' }
  }
  for (const [i,ref] of refs.entries()) {
    const src = manifest.get(ref.getAttribute('idref'))
    if (!src || !entries.has(src)) throw new BookError('EPUB com capítulo ausente ou dependente de recurso externo.')
    report('Lendo capítulo ' + (i+1) + ' de ' + refs.length)
    if (types.get(src)?.startsWith('image/')) await flow.illustration(src)
    else {
      if (!['application/xhtml+xml','text/html'].includes(types.get(src))) throw new BookError('Formato de capítulo incompatível.')
      const body = first(await xml(src),'body')
      if (!body) throw new BookError(corrupt)
      if (first(body,'audio') || first(body,'video') || first(body,'object')) {
        warning = 'Livro importado sem os recursos multimídia ou interativos.'
      }
      await flow.chapter(body,src)
    }
  }
  const content = flow.finish()
  if (!content.text.trim()) throw new BookError('EPUB sem texto legível. Verifique se o livro exige recursos externos ou interativos.')
  if (coverPath && ['application/xhtml+xml','text/html'].includes(types.get(coverPath))) {
    try {
      const doc = await xml(coverPath)
      const img = first(doc,'img') || first(doc,'image')
      coverPath = resolve(coverPath,img?.getAttribute('src') || img?.getAttribute('xlink:href') || img?.getAttribute('href'))?.path
    } catch { coverPath = null }
  }
  const cover = coverPath && (await image(coverPath))?.blob
  return {id:crypto.randomUUID?.() ?? crypto.getRandomValues(new Uint32Array(4)).join('-'),
    format:'epub', file, metadata, author, language:metadata.language, cover:cover || null,
    title:metadata.title && !/^untitled$/i.test(metadata.title) ? metadata.title : file.name.replace(/\.epub$/i,''), extractionVersion:2, warning, ...content}
}
