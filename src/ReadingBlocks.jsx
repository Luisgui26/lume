import { useEffect, useRef, useState } from 'react'

import { epubDisplayText } from './epubFlow'

function formatted(text, block) {
  let cursor = block.start
  if (!block.runs?.length) return text.slice(cursor,block.end)
  const parts = []
  for (const run of block.runs) {
    parts.push(text.slice(cursor,run.start))
    let value = text.slice(run.start,run.end)
    if (run.bold) value = <strong>{value}</strong>
    if (run.italic) value = <em>{value}</em>
    const Tag = run.script || 'span'
    if (run.target) value = <button className="reference" data-position={run.target.position} data-image={run.target.image}>{value}</button>
    parts.push(<Tag key={run.start}>{value}</Tag>)
    cursor = run.end
  }
  parts.push(text.slice(cursor,block.end))
  return parts
}

export function Editorial({ book, blocks }) {
  const root = useRef(null)
  useEffect(() => {
    if (!root.current || !blocks.some(b => b.type === 'image')) return
    const urls = new Map()
    const observer = new IntersectionObserver(entries => {
      for (const {target,isIntersecting} of entries) {
        if (isIntersecting && !urls.has(target)) {
          const url = URL.createObjectURL(blocks[target.dataset.index].blob)
          urls.set(target,url)
          target.src = url
        } else if (!isIntersecting && urls.has(target)) {
          target.removeAttribute('src')
          URL.revokeObjectURL(urls.get(target))
          urls.delete(target)
        }
      }
    }, {root:root.current.closest('.page-window'),rootMargin:'100%'})
    for (const img of root.current.parentElement.querySelectorAll('img')) observer.observe(img)
    return () => {
      observer.disconnect()
      for (const url of urls.values()) URL.revokeObjectURL(url)
    }
  }, [blocks])
  const text = book.format === 'epub' ? epubDisplayText(book.text) : book.text
  return blocks.map((b,i) => {
    if (b.type === 'image') {
      const caption = blocks[i+1]?.type === 'caption' ? 'caption-'+i : undefined
      return <figure key={i} ref={i === 0 ? root : null} aria-describedby={caption}>
        <img draggable={false} data-index={i} alt={b.alt ?? 'Ilustração da página '+b.page} width={Math.ceil(b.width)} height={Math.ceil(b.height)}
          style={{aspectRatio:b.width+'/'+b.height,width:Math.round(b.width*1.6)+'px'}} />
      </figure>
    }
    const Tag = ({heading:'h2',subheading:'h3',quote:'blockquote',epigraph:'blockquote'})[b.type] ?? 'p'
    return <Tag key={i} ref={i === 0 ? root : null} className={b.type}
      id={b.type === 'caption' ? 'caption-'+(i-1) : undefined}
      data-align={b.align} data-center={b.center}>{formatted(text,b)}</Tag>
  })
}

export function Viewer({ book, view, close }) {
  const dialog = useRef(null)
  const [number,setNumber] = useState(view.number)
  const [result,setResult] = useState(null)
  const [large,setLarge] = useState(false)
  useEffect(() => {
    const node = dialog.current
    node.showModal()
    return () => node.close()
  }, [])
  useEffect(() => {
    let active = true, url
    async function load() {
      const data = view.blob ? view : await (await import('./pdf')).original(book,number,view.position)
      if (!active) return
      url = URL.createObjectURL(data.blob)
      setResult({...data,url})
    }
    load().catch(() => { if (active) setResult({error:true}) })
    return () => {
      active = false
      if (url) URL.revokeObjectURL(url)
    }
  }, [book,number,view])
  function move(delta) {
    setResult(null)
    setNumber(result.number+delta)
  }
  return <dialog className="viewer" ref={dialog} onCancel={close} aria-label={view.blob ? 'Ilustração' : 'Página original'}>
    <nav>
      {result?.number && <>
        <button disabled={result.number===1} onClick={() => move(-1)} aria-label="Original anterior">‹</button>
        {result.number} / {result.count}
        <button disabled={result.number===result.count} onClick={() => move(1)} aria-label="Original seguinte">›</button>
      </>}
      <button onClick={close}>Fechar</button>
    </nav>
    <section>{result?.url ? <img src={result.url} className={large ? 'large' : ''}
      onClick={() => setLarge(!large)} alt={view.blob ? 'Ilustração' : 'Página original '+result.number} /> :
      result?.error ? 'Não foi possível abrir a imagem.' : 'Carregando…'}</section>
  </dialog>
}
