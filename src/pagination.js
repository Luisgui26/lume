// Cada imagem ocupa uma posição apenas no fluxo visual, sem deslocar o texto salvo.
export function readingFlow(book) {
  const blocks = book.blocks?.filter(b => !['header','footer'].includes(b.type)) ??
    Array.from(book.text.matchAll(/[^\n]+/g), m => ({
      type:'paragraph', start:m.index, end:m.index+m[0].length,
    }))
  const starts = []
  let length = 0
  for (const block of blocks) {
    starts.push(length)
    length += Math.max(1,block.end-block.start)
  }

  function indexAt(offset) {
    let low = 0, high = starts.length
    while (low+1 < high) {
      const mid = Math.floor((low+high)/2)
      if (starts[mid] <= offset) low = mid
      else high = mid
    }
    return low
  }

  function locate(position,image) {
    if (blocks[image]?.type === 'image' && Math.min(book.text.length-1,blocks[image].start) === position) return starts[image]
    if (position == null) return 0
    const i = blocks.findIndex(b => b.end > position)
    if (i < 0) return length-1
    const b = blocks[i]
    if (position < b.start && i && position-blocks[i-1].end+1 < b.start-position) return starts[i]-1
    return starts[i]+Math.max(0,position-b.start)
  }

  function source(offset) {
    const i = indexAt(offset)
    const b = blocks[i]
    return {position:Math.min(book.text.length-1,b.start+offset-starts[i]),
      image:b.type === 'image' ? i : undefined, number:b.page}
  }
  return {blocks,starts,length,indexAt,locate,source}
}

// A largura de cada coluna é a da janela de leitura.
export function measure(flow, {starts,length,indexAt}) {
  const width = flow.getBoundingClientRect().width
  const gap = parseFloat(getComputedStyle(flow).columnGap)
  const stride = width + gap
  const columns = Math.max(1, Math.round((flow.scrollWidth + gap) / stride))

  const range = document.createRange()

  function character(offset) {
    const i = indexAt(offset)
    const element = flow.children[i]
    if (element.tagName === 'FIGURE') return element.getBoundingClientRect()
    let node = element.firstChild
    let local = offset-starts[i]
    if (node.nodeType !== Node.TEXT_NODE || element.childNodes.length > 1) {
      const walker = document.createTreeWalker(element,NodeFilter.SHOW_TEXT)
      node = walker.nextNode()
      while (node && local >= node.length) {
        local -= node.length
        node = walker.nextNode()
      }
      if (!node) return element.getBoundingClientRect()
    }
    range.setStart(node, local)
    range.setEnd(node, local + 1)
    return range.getBoundingClientRect()
  }

  // O scrollWidth pode informar só a coluna visível. Confira onde o texto termina.
  const bounds = flow.getBoundingClientRect()
  const last = character(length - 1)
  const column = x => Math.max(0, Math.floor((x + 1) / stride))
  const lastColumn = column(last.left - bounds.left)
  const vertical = lastColumn === 0 && last.top >= bounds.bottom
  const breaks = vertical ? verticalPages(flow, bounds) : null
  const total = breaks ? breaks.length : Math.max(columns, lastColumn + 1)

  function pageAt(offset) {
    const rect = character(offset)
    const origin = flow.getBoundingClientRect()
    if (!breaks) return Math.min(total - 1, column(rect.left - origin.left))
    const y = rect.top - origin.top
    return Math.max(0, breaks.findLastIndex(top => top <= y + 0.5))
  }

  function display(page) {
    if (!breaks) {
      flow.style.clipPath = ''
      flow.style.transform = 'translateX(' + (-page * stride) + 'px)'
      return
    }
    const top = breaks[page]
    const bottom = breaks[page + 1] ?? top + bounds.height
    flow.style.transform = 'translateY(' + (-top) + 'px)'
    flow.style.clipPath = 'inset(' + top + 'px 0 ' + (bounds.height - bottom) + 'px 0)'
  }

  // Localiza apenas o início da coluna solicitada.
  function startOf(page) {
    let low = 0
    let high = length - 1
    while (low < high) {
      const mid = Math.floor((low + high) / 2)
      if (pageAt(mid) < page) low = mid + 1
      else high = mid
    }
    return low
  }
  return { total, display, pageAt, startOf }
}


// Só percorre as linhas se o navegador não fragmentou o texto em colunas.
function verticalPages(flow, bounds) {
  const range = document.createRange()
  const breaks = [0]
  for (const paragraph of flow.children) {
    range.selectNodeContents(paragraph)
    const rect = paragraph.getBoundingClientRect()
    const atomic = paragraph.matches('figure,h2,h3,.caption') && rect.height <= bounds.height
    const lines = atomic ? [rect] : range.getClientRects()
    for (const line of lines) {
      const top = line.top - bounds.top
      const previous = breaks[breaks.length - 1]
      if (line.bottom - bounds.top > previous + bounds.height + 0.5 && top > previous + 1) {
        breaks.push(top)
      }
    }
  }
  return breaks
}
