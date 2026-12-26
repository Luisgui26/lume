const ignored = new Set('script style iframe frame object embed form input button audio video canvas template link meta noscript'.split(' '))
const containers = new Set('section article main div p header footer aside blockquote figure figcaption pre address ol ul li dl dt dd table tr h1 h2 h3 h4 h5 h6 hr'.split(' '))
const typeOf = el => (el.getAttributeNS('http://www.idpf.org/2007/ops','type') || el.getAttribute('epub:type') || '').split(/\s+/)
const key = (path,id='') => path+'\0'+id

// Adobe Asmall a Zsmall: um ?ndice por letra.
export function epubDisplayText(text) {
  return text.replace(/[\uf761-\uf77a]/g, letter =>
    String.fromCharCode(65 + letter.charCodeAt(0) - 0xf761))
}

function classify(el, inherited) {
  const name = el.localName
  const roles = typeOf(el)
  if (roles.includes('epigraph')) return 'epigraph'
  if (roles.some(r => ['footnote','endnote','rearnote'].includes(r)) || el.getAttribute('role') === 'doc-footnote') return 'footnote'
  if (roles.includes('subtitle')) return 'subheading'
  if (/^h[12]$/.test(name)) return 'heading'
  if (/^h[3-6]$/.test(name)) return 'subheading'
  if (name === 'blockquote') return 'quote'
  if (name === 'figcaption') return 'caption'
  if (name === 'li') return 'list'
  if (name === 'tr') return 'row'
  if (name === 'hr') return 'separator'
  return inherited
}

export function documentFlow(resolve,image,tooLarge) {
  const blocks = [], chunks = [], chapters = [], toc = [], headings = []
  const anchors = new Map()
  const links = []
  let length = 0, nodes = 0

  function navigation(doc,path,ncx) {
    const root = ncx ? doc : Array.from(doc.getElementsByTagNameNS('*','nav')).find(el => typeOf(el).includes('toc'))
    if (!root) return false
    for (const el of Array.from(root.getElementsByTagNameNS('*',ncx ? 'navPoint' : 'a'))) {
      if (toc.length >= 10000) tooLarge()
      const href = ncx ? el.getElementsByTagNameNS('*','content')[0]?.getAttribute('src') : el.getAttribute('href')
      const address = resolve(path,href)
      if (!address) continue
      let level = 1
      for (let p = el.parentElement; p; p = p.parentElement) {
        if (p.localName === (ncx ? 'navPoint' : 'li')) level++
      }
      const title = (ncx ? el.getElementsByTagNameNS('*','navLabel')[0] : el)?.textContent.trim()
      if (title) toc.push({title,level,...address})
    }
    return toc.length > 0
  }

  async function illustration(path,alt='',inline) {
    const data = await image(path,inline)
    if (blocks.length >= 80000) tooLarge()
    if (data) blocks.push({type:'image',start:length,end:length,alt,...data})
    return !!data
  }

  async function chapter(body,path) {
    const chapter = {path,start:length,block:blocks.length}
    chapters.push(chapter)
    anchors.set(key(path),{position:length,block:blocks.length})
    let text = '', runs = [], info, marker = ''
    function flush() {
      text = text.trimEnd()
      if (!text) return
      const end = length + text.length
      while (runs.length && runs.at(-1).start >= end) runs.pop()
      if (runs.length) runs.at(-1).end = Math.min(end,runs.at(-1).end)
      if (/^([*⁂•·]\s*)+$/.test(text)) info.type = 'separator'
      if (info.level) {
        headings.push({title:text,level:info.level,path,position:length})
        chapter.title ??= text
      }
      blocks.push({...info,start:length,end,runs})
      chunks.push(text+'\n')
      length = end+1
      text = ''
      runs = []
      if (length > 8000000 || blocks.length > 80000) tooLarge()
    }
    function append(raw,context) {
      let part = raw.replace(/[ \t\r\n]+/g,' ')
      if (!text || /[ \n]$/.test(text)) part = part.replace(/^ /,'')
      if (!part) return
      if (!text) {
        info = context.info
        text = marker
        marker = ''
      }
      const start = length + text.length
      text += part
      const {bold,italic,script,link} = context
      if (bold || italic || script || link) {
        const run = {start,end:length+text.length,bold,italic,script}
        if (link) links.push([run,link])
        runs.push(run)
      }
    }
    async function walk(el,parent,depth) {
      if (++nodes > 350000 || depth > 100) tooLarge()
      if (el.nodeType === 3 || el.nodeType === 4) return append(el.data,parent)
      if (el.nodeType !== 1) return
      const tag = el.localName
      if (ignored.has(tag) || el.hasAttribute('hidden')) return
      const boundary = containers.has(tag) || tag === 'img' || tag === 'svg'
      if (boundary) flush()
      const id = el.getAttribute('id') || el.getAttribute('name')
      if (id) anchors.set(key(path,id),{position:length+text.length,block:blocks.length})
      if (tag === 'br') {
        if (text) text += '\n'
        return
      }
      if (tag === 'img' || tag === 'svg') {
        const img = tag === 'img' ? el : el.getElementsByTagNameNS('*','image')[0]
        const href = img?.getAttribute('src') || img?.getAttribute('href') || img?.getAttribute('xlink:href')
        const alt = el.getAttribute('alt') || el.getAttribute('aria-label') || ''
        if (!await illustration(resolve(path,href)?.path,alt,img ? null : el) && alt) {
          append(alt,parent)
          flush()
        }
        return
      }
      const ctx = {...parent}
      const style = el.getAttribute('style') || ''
      const align = style.match(/text-align:\s*(center|right)\b/i)?.[1] || el.getAttribute('align')
      const type = classify(el,parent.info.type)
      ctx.info = {type,align:['center','right'].includes(align) ? align : parent.info.align,
        level:/^h[1-6]$/.test(tag) ? Number(tag[1]) : parent.info.level}
      if (tag === 'ol') ctx.counter = {next:Number(el.getAttribute('start')) || 1}
      if (tag === 'ul') ctx.counter = null
      if (tag === 'li') marker = ctx.counter ? ctx.counter.next++ + '. ' : '• '
      if (tag === 'td' || tag === 'th') {
        if (text) append(' | ',ctx)
      }
      if (['b','strong','th'].includes(tag) || /font-weight:\s*(bold|[7-9]00)/i.test(style)) ctx.bold = true
      if (['i','em','cite'].includes(tag) || /font-style:\s*italic/i.test(style)) ctx.italic = true
      if (tag === 'sub' || tag === 'sup') ctx.script = tag
      if (tag === 'a') ctx.link = resolve(path,el.getAttribute('href'))
      if (tag === 'hr') append('⁂',ctx)
      for (const child of el.childNodes) await walk(child,ctx,depth+1)
      if (boundary) flush()
      if (tag === 'li') marker = ''
    }
    await walk(body,{info:{type:'paragraph'}},0)
    flush()
    chapter.end = length
  }

  function finish() {
    function target({path,fragment}) {
      const anchor = anchors.get(key(path,fragment))
      if (!anchor || anchor.position >= length && !blocks[anchor.block]) return
      return {position:Math.min(length-1,anchor.position),
        image:blocks[anchor.block]?.type === 'image' ? anchor.block : undefined}
    }
    for (const [run,address] of links) run.target = target(address)
    return {text:chunks.join(''),blocks,chapters,headings,
      toc:toc.length ? toc.map(item => ({...item,...target(item)})) : headings}
  }
  return {chapter,illustration,navigation,finish}
}
