// A reconstrução do texto canônico mantém as regras da primeira versão do Lume.
// A geometria visual é calculada separadamente no sistema de coordenadas da tela.
function rolesOf(node, roles = new Map(), inherited) {
  const role = /^(H[1-6]?|Caption|Note|BlockQuote|LI|Table)$/.test(node?.role) ? node.role : inherited
  if (node?.id && role) roles.set(node.id, role)
  for (const child of node?.children ?? []) rolesOf(child, roles, role)
  return roles
}

// IDs dos versaletes no subconjunto de Times New Roman com mapa Unicode incompleto.
function pdfLetter(item, font) {
  if (item.str !== '\0' || !font?.name?.endsWith('+TimesNewRomanPSMT')) return item.str
  const widths = font.widths
  if (widths?.[3469] !== 479.98047 || widths[3471] !== 506.83594) return item.str
  const width = item.width * 1000 / item.height
  if (Math.abs(width - widths[3469]) < .001) return 'T'
  if (Math.abs(width - widths[3471]) < .001) return 'V'
  return item.str
}

export function readLines(items, viewport, tree, fonts, base = 0) {
  const roles = rolesOf(tree)
  const stack = []
  const lines = []
  let line
  for (const item of items) {
    if (item.type) {
      if (item.type === 'endMarkedContent') stack.pop()
      else stack.push(roles.get(item.id) ?? stack.at(-1))
      continue
    }
    if (!item.str?.trim()) {
      if (line && item.str) line.text += item.str
      if (item.hasEOL) line = null
      continue
    }
    const [a,b,,,x,y] = item.transform
    const size = item.height || 12
    if (!line || Math.abs(y - line.y) > size * .45) {
      line = { x, y, size, text: '', runs: [], role: stack.at(-1) }
      lines.push(line)
    }
    if (x - line.end > size * .12) line.text += ' '
    const font = fonts?.has(item.fontName) && fonts.get(item.fontName)
    const bold = font?.bold || font?.black
    const italic = font?.italic
    const script = size < line.size * .86 && Math.abs(line.y-y) > size * .14
      ? y > line.y ? 'sup' : 'sub' : ''
    if (bold || italic || script) line.runs.push({
      start: line.text.length, end: line.text.length + item.str.length,
      bold: !!bold, italic: !!italic, script,
    })
    line.text += pdfLetter(item,font)
    line.end = x + item.width
    if (viewport) {
      const [left, top] = viewport.convertToViewportPoint(x,y)
      const angle = Math.atan2(b,a) + viewport.rotation * Math.PI / 180
      const em = size * viewport.userUnit
      line.rotated ||= Math.abs(Math.sin(angle)) > .1 || item.dir === 'ttb'
      line.left ??= left
      line.top ??= top
      line.right = left + item.width * viewport.userUnit * Math.cos(angle)
      line.em ??= em
    }
    if (item.hasEOL) line = null
  }
  let text = ''
  const right = lines.reduce((max,l) => Math.max(max,l.end), 0)
  lines.forEach((l,i) => {
    const prev = lines[i-1]
    if (prev) {
      l.breakBefore = Math.abs(prev.y-l.y) > 1.75*l.size || l.x-prev.x > l.size ||
        right-prev.end > 5*l.size || Math.abs(prev.size-l.size) > 2
      text += l.breakBefore ? '\n' : text.endsWith('-') ? '' : ' '
    }
    l.start = base + text.length
    const shift = l.start - (l.text.length-l.text.trimStart().length)
    l.text = l.text.trim()
    text += l.text
    l.stop = base + text.length
    for (const run of l.runs) {
      run.start = Math.max(l.start, run.start + shift)
      run.end = Math.min(l.stop, run.end + shift)
    }
    l.bold = l.runs.reduce((n,r) => n + (r.bold ? r.end-r.start : 0),0) > l.text.length * .65
  })
  return { text, lines }
}

function bodySize(lines) {
  const counts = new Map()
  for (const l of lines) {
    const size = Math.round(l.em * 2)/2
    counts.set(size, (counts.get(size) || 0) + l.text.length)
  }
  return [...counts].sort((a,b) => b[1]-a[1])[0]?.[0]
}

function numeral(value) {
  if (/^\d{1,3}$/.test(value)) return Number(value)
  if (!value || !/^c{0,3}(xc|xl|l?x{0,3})(ix|iv|v?i{0,3})$/i.test(value)) return null
  const digits = [...value.toLowerCase()].map(c => ({i:1,v:5,x:10,l:50,c:100})[c])
  return digits.reduce((sum,n,i) => sum + (n < digits[i+1] ? -n : n),0)
}

const list = /^(?:[•▪◦]|\d+[.)]|[a-z]\))\s/i
const note = /^(?:\d+[.)]?|[*†‡¹²³])\s+\S/
const title = /^(?:prólogo|epílogo|introdução|conclusão|(?:capítulo|parte)\s+\S+)/i

function margins(pages) {
  const recent = new Map()
  for (const {lines, width, height, body, page} of pages) {
    for (const [type,l,neighbor] of [['header',lines[0],lines[1]],['footer',lines.at(-1),lines.at(-2)]]) {
      if (!neighbor || l.rotated || l.role || l.em > body*1.05 || l.text.length > 85 ||
          (type === 'header' ? l.top > height*.105 : l.top < height*.89) ||
          Math.abs(neighbor.top-l.top) < body*1.95) continue
      const normalized = l.text.toLowerCase().replace(/\s+/g,' ').replace(/^[–—-]\s*|\s*[–—-]$/g,'')
      const number = numeral(normalized)
      if (number === null && (list.test(normalized) || note.test(normalized) && (type === 'footer' || l.em < body*.94) ||
          /[.!?]$/.test(normalized) || !/\p{L}/u.test(normalized))) continue
      const key = type + ':' + (number === null ? normalized.replace(/^\d{1,3} |(?<!capítulo|parte|seção) \d{1,3}$/g,'').replaceAll(' ','') :
        /^\d/.test(normalized) ? '#arabic' : '#roman')
      const prior = (recent.get(key) ?? []).filter(p => page-p.page <= 4)
      const current = {l,page,y:l.top/height,x:[l.left/width,l.right/width,(l.left+l.right)/2/width],number}
      const matches = prior.filter(p => Math.abs(current.y-p.y)<.012 && Math.abs(l.em-p.l.em)<.9 &&
        current.x.some((x,i) => Math.abs(x-p.x[i])<.025) &&
        (number === null || number-p.number === page-p.page))
      const step = matches.some(p => page-p.page === 1) ? 1 : 2
      if (matches.some(p => page-p.page === step) &&
          matches.some(p => page-p.page === 2*step)) {
        for (const p of [...matches,current]) p.l.hidden = type
      }
      recent.set(key,[...prior,current])
    }
  }
}

function classify(l, prev, next, page) {
  const {body,width,height,outline} = page
  const ratio = l.em/body
  const centered = Math.abs(l.left+l.right-width) < width*.07 && l.right-l.left < width*.83
  const before = !prev || l.top-prev.top > body*1.85
  const after = !next || next.top-l.top > body*1.7
  const short = l.text.length < 105 && !/[.!?]$/.test(l.text)
  const bookmark = outline?.get(l.text.toLowerCase())
  if (l.hidden) return l.hidden
  if (l.rotated) return 'paragraph'
  if (l.role === 'Table') return 'table'
  if (/^H/.test(l.role)) return /^H[2-6]$/.test(l.role) ? 'subheading' : 'heading'
  if (l.role === 'LI') return 'list'
  if (l.role === 'Note' || (ratio < .88 && l.top > height*.72 && note.test(l.text))) return 'footnote'
  if (l.role === 'Caption' || l.caption) return 'caption'
  if (l.role === 'BlockQuote') return 'quote'
  if (before && after && l.left > width*.18 && l.right < width*.84 && ratio <= 1 &&
      l.runs.some(r => r.italic && r.end-r.start > l.text.length*.75) && l.text.length > 24) {
    return l.top < height*.36 ? 'epigraph' : 'quote'
  }
  if (list.test(l.text)) return 'list'
  if (/^([*⁂❦◆•~—]\s*)+$/.test(l.text)) return 'separator'
  if (short && (before || after) && (ratio >= 1.18 ||
      ((centered || l.bold) && (before && after || ratio > 1.06)) ||
      ((bookmark || title.test(l.text)) && (centered || l.bold || before && after && (!prev || prev.hidden) && l.top < height*.32) && ratio >= .98))) {
    return bookmark > 1 || (!bookmark && ratio < 1.36 && !title.test(l.text)) ? 'subheading' : 'heading'
  }
  return 'paragraph'
}

export function structure(pages) {
  const typical = bodySize(pages.flatMap(p => p.lines)) || 12
  for (const p of pages) p.body = p.lines.length >= 4 ? bodySize(p.lines) || typical : typical
  margins(pages)
  const blocks = []
  for (const p of pages) {
    const {lines,page,images} = p
    const queue = [...images]
    function insert(image, start) {
      const { width, height, blob } = image
      blocks.push({ width, height, blob, page, start, end:start, type:'image' })
    }
    lines.forEach((l,i) => {
      while (queue.length && queue[0].top < l.top) {
        const image = queue.shift()
        insert(image,l.start)
        const gap = l.top-image.top-image.height
        l.caption = gap >= 0 && gap < 2.6*p.body && l.text.length < 160 &&
          (/^(fig(?:ura)?\.?|imagem|ilustração|figure)\s/i.test(l.text) ||
           l.em < p.body*.94 && Math.abs(l.left+l.right-2*image.left-image.width)<p.width*.18)
      }
      const prior = blocks.at(-1)
      let type = classify(l,lines[i-1],lines[i+1],p)
      if (type === 'paragraph' && prior?.page === page && !l.breakBefore &&
          ['caption','footnote','quote','list'].includes(prior.type) && l.em <= lines[i-1].em*1.04) type = prior.type
      if (prior?.page === page && prior.type === type && !l.breakBefore &&
          ['paragraph','quote','caption','footnote'].includes(type)) {
        prior.end = l.stop
        prior.runs.push(...l.runs)
      } else {
        const center = Math.abs(l.left+l.right-p.width) < p.width*.07
        blocks.push({page,type,start:l.start,end:l.stop,runs:l.runs,center})
      }
    })
    for (const image of queue) insert(image,p.end)
  }
  for (const block of blocks) {
    if (!block.runs?.length) delete block.runs
    if (!block.center || !['heading','subheading'].includes(block.type)) delete block.center
  }
  return blocks
}
