import { readLines, structure } from './editorial'
import { illustrations, raster } from './graphics'
import { getDocument, GlobalWorkerOptions } from 'pdfjs-dist'
import worker from 'pdfjs-dist/build/pdf.worker.mjs?url'

GlobalWorkerOptions.workerSrc = worker

// O build inclui mapas de caracteres, fontes padrão e decodificadores do PDF.js.
const resources = import.meta.env.PROD ? {
  cMapUrl: '/pdfjs/cmaps/', cMapPacked: true, standardFontDataUrl: '/pdfjs/standard_fonts/',
  wasmUrl: '/pdfjs/wasm/', iccUrl: '/pdfjs/iccs/',
} : {}

async function preview(pdf, info) {
  const name = info?.Author?.trim()
  const author = name && name.length <= 120 && !/^(unknown|anonymous|desconhecido|user|admin|autor|anônimo|microsoft|adobe|scanner|n\/a)\b|@|https?:/i.test(name)
    ? name : null
  const canvas = document.createElement('canvas')
  try {
    const page = await pdf.getPage(1)
    const { width, height } = page.getViewport({ scale: 1 })
    const viewport = page.getViewport({ scale: Math.min(432 / width, 864 / height) })
    canvas.width = Math.ceil(viewport.width)
    canvas.height = Math.ceil(viewport.height)
    await page.render({ canvas, viewport }).promise
    const cover = await new Promise(resolve => canvas.toBlob(resolve, 'image/webp', 0.84))
    return { author, cover }
  } catch {
    return { author, cover: null }
  } finally {
    canvas.width = canvas.height = 0
  }
}

export async function existingPreview(file) {
  const task = getDocument({ ...resources, data: await file.arrayBuffer() })
  try {
    const pdf = await task.promise
    const metadata = await pdf.getMetadata().catch(() => null)
    return await preview(pdf, metadata?.info)
  } finally {
    await task.destroy()
  }
}

async function bookmarks(pdf) {
  const result = new Map()
  async function visit(entries, level) {
    for (const entry of entries ?? []) {
      try {
        const dest = typeof entry.dest === 'string' ? await pdf.getDestination(entry.dest) : entry.dest
        if (dest) {
          const page = (Number.isInteger(dest[0]) ? dest[0] : await pdf.getPageIndex(dest[0])) + 1
          if (!result.has(page)) result.set(page,new Map())
          result.get(page).set(entry.title.trim().toLowerCase(),level)
        }
      } catch { /* Marcador sem destino utilizável. */ }
      await visit(entry.items,level+1)
    }
  }
  await visit(await pdf.getOutline().catch(() => []),1)
  return result
}

export async function original(book, number, position) {
  const task = getDocument({ ...resources, data: await book.file.arrayBuffer() })
  try {
    const pdf = await task.promise
    // Livros antigos não possuem mapa de páginas. Só localize o trecho sob demanda.
    if (!number) {
      let offset = 0
      for (number = 1; number < pdf.numPages; number++) {
        const source = await pdf.getPage(number)
        const { text } = readLines((await source.getTextContent()).items)
        source.cleanup()
        if (text) offset += text.length+1
        if (offset > position) break
      }
    }
    const page = await pdf.getPage(number)
    const viewport = page.getViewport({scale:1})
    const blob = await raster(page,viewport,{left:0,top:0,width:viewport.width,height:viewport.height},2400)
    if (!blob) throw new Error('Página indisponível.')
    return { blob, number, count:pdf.numPages }
  } finally {
    await task.destroy()
  }
}

export async function extractBook(file, report, previous, refresh = false) {
  const data = new Uint8Array(await file.arrayBuffer())
  if (!new TextDecoder().decode(data.subarray(0, 1024)).includes('%PDF-')) {
    throw new Error('Selecione um PDF válido.')
  }
  const task = getDocument({ ...resources, fontExtraProperties:true, data })
  try {
    const pdf = await task.promise
    const metadata = await pdf.getMetadata().catch(() => null)
    const title = metadata?.info.Title?.trim()
    const details = previous ? null : await preview(pdf, metadata?.info)
    const outline = await bookmarks(pdf)
    const pages = []
    let text = ''
    for (let n = 1; n <= pdf.numPages; n++) {
      report('Extraindo página ' + n + ' de ' + pdf.numPages)
      const page = await pdf.getPage(n)
      const viewport = page.getViewport({scale:1})
      const [content,tree,ops] = await Promise.all([
        page.getTextContent({includeMarkedContent:true}),
        page.getStructTree().catch(() => null),
        page.getOperatorList().catch(() => null),
      ])
      const result = readLines(content.items,viewport,tree,page.commonObjs,text ? text.length+1 : 0)
      if (result.text) text += (text ? '\n' : '') + result.text
      const images = ops && !refresh ? await illustrations(page,viewport,ops,result.lines).catch(() => []) : []
      pages.push({page:n,width:viewport.width,height:viewport.height,lines:result.lines,
        end:text.length,images,outline:outline.get(n)})
      page.cleanup()
    }
    if (!text) throw new Error('PDF sem texto extraível. A leitura adaptável ainda não aceita documentos digitalizados como imagem.')
    if (refresh) {
      if (previous.text.length !== text.length ||
          previous.text.replace(/\0/g, (_, index) => text[index]) !== text) {
        throw new Error('A nova extra??o alteraria as posi??es de leitura. A vers?o anterior foi mantida.')
      }
      return {text}
    }
    if (previous && previous.text !== text) throw new Error('O texto mudou. A extração anterior foi mantida para preservar sua posição.')
    const blocks = structure(pages)
    let cursor = 0
    for (const block of blocks) {
      if (block.start < cursor || block.end > text.length || block.end < block.start ||
          text.slice(cursor,block.start).trim()) throw new Error('Intervalos de leitura inválidos.')
      cursor = block.end
    }
    if (text.slice(cursor).trim() || !blocks.some(b => b.end>b.start && !['header','footer'].includes(b.type))) {
      throw new Error('Não foi possível validar a leitura.')
    }
    const extraction = { blocks, extractionVersion:2 }
    if (previous) return extraction
    return {
      id: crypto.randomUUID?.() ?? crypto.getRandomValues(new Uint32Array(4)).join('-'),
      title: title && !/^untitled$/i.test(title) ? title : file.name.replace(/\.pdf$/i, ''),
      ...details, ...extraction, file, text, pageCount: pdf.numPages,
      language: metadata?.info?.Language ?? metadata?.metadata?.get('dc:language'),
    }
  } finally {
    await task.destroy()
  }
}
