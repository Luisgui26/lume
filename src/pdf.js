import { getDocument, GlobalWorkerOptions } from 'pdfjs-dist'
import worker from 'pdfjs-dist/build/pdf.worker.mjs?url'

GlobalWorkerOptions.workerSrc = worker

// O build inclui mapas de caracteres, fontes padrão e decodificadores do PDF.js.
const resources = import.meta.env.PROD ? {
  cMapUrl: '/pdfjs/cmaps/', cMapPacked: true, standardFontDataUrl: '/pdfjs/standard_fonts/',
  wasmUrl: '/pdfjs/wasm/', iccUrl: '/pdfjs/iccs/',
} : {}

function pageText(items) {
  const lines = []
  let line
  for (const item of items) {
    if (!item.str?.trim()) {
      if (line && item.str) line.text += item.str
      if (item.hasEOL) line = null
      continue
    }
    const [, , , , x, y] = item.transform
    const size = item.height || 12
    if (!line || Math.abs(y - line.y) > size * 0.45) {
      line = { x, y, size, text: '' }
      lines.push(line)
    }
    if (x - line.end > size * 0.12) line.text += ' '
    line.text += item.str
    line.end = x + item.width
    if (item.hasEOL) line = null
  }

  let text = ''
  const right = lines.reduce((max, l) => Math.max(max, l.end), 0)
  lines.forEach(({ x, y, size, text: value }, i) => {
    const prev = lines[i - 1]
    if (prev) {
      const paragraph = Math.abs(prev.y - y) > 1.75 * size ||
        x - prev.x > size || right - prev.end > 5 * size ||
        Math.abs(prev.size - size) > 2
      text += paragraph ? '\n' : text.endsWith('-') ? '' : ' '
    }
    text += value.trim()
  })
  return text
}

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

export async function extractBook(file, report) {
  const data = new Uint8Array(await file.arrayBuffer())
  if (!new TextDecoder().decode(data.subarray(0, 1024)).includes('%PDF-')) {
    throw new Error('Selecione um PDF válido.')
  }
  const task = getDocument({ ...resources, data })
  try {
    const pdf = await task.promise
    const metadata = await pdf.getMetadata().catch(() => null)
    const title = metadata?.info.Title?.trim()
    const details = await preview(pdf, metadata?.info)
    const pages = []
    for (let n = 1; n <= pdf.numPages; n++) {
      report('Extraindo página ' + n + ' de ' + pdf.numPages)
      const page = await pdf.getPage(n)
      const { items } = await page.getTextContent()
      pages.push(pageText(items))
      page.cleanup()
    }
    const text = pages.filter(Boolean).join('\n')
    if (!text) throw new Error('PDF sem texto extraível. A leitura adaptável ainda não aceita documentos digitalizados como imagem.')
    return {
      id: crypto.randomUUID?.() ?? crypto.getRandomValues(new Uint32Array(4)).join('-'),
      title: title && !/^untitled$/i.test(title) ? title : file.name.replace(/\.pdf$/i, ''),
      ...details, file, text, pageCount: pdf.numPages,
      language: metadata?.info?.Language ?? metadata?.metadata?.get('dc:language'),
    }
  } finally {
    await task.destroy()
  }
}
