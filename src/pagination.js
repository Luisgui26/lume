// A largura de cada coluna é a da janela de leitura.
export function measure(flow, starts, length) {
  const width = flow.getBoundingClientRect().width
  const gap = parseFloat(getComputedStyle(flow).columnGap)
  const stride = width + gap
  const columns = Math.max(1, Math.round((flow.scrollWidth + gap) / stride))

  const range = document.createRange()

  function character(offset) {
    // Os índices incluem as quebras de parágrafo do texto armazenado.
    let low = 0
    let high = starts.length
    while (low + 1 < high) {
      const mid = Math.floor((low + high) / 2)
      if (starts[mid] <= offset) low = mid
      else high = mid
    }
    const node = flow.children[low].firstChild
    const local = Math.min(node.length - 1, offset - starts[low])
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
    for (const line of range.getClientRects()) {
      const top = line.top - bounds.top
      const previous = breaks[breaks.length - 1]
      if (line.bottom - bounds.top > previous + bounds.height + 0.5 && top > previous + 1) {
        breaks.push(top)
      }
    }
  }
  return breaks
}
