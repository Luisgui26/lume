// A largura de cada coluna é a da janela de leitura.
export function measure(flow, starts, length) {
  const width = flow.getBoundingClientRect().width
  const gap = parseFloat(getComputedStyle(flow).columnGap)
  const stride = width + gap
  const total = Math.max(1, Math.round((flow.scrollWidth + gap) / stride))

  const range = document.createRange()

  function pageAt(offset) {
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
    const x = range.getBoundingClientRect().left - flow.getBoundingClientRect().left
    return Math.max(0, Math.min(total - 1, Math.floor((x + 1) / stride)))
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
  return { total, stride, pageAt, startOf }
}

