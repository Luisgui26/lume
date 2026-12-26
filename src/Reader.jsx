import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Editorial, Viewer } from './ReadingBlocks'
import { measure, readingFlow } from './pagination'
import { savePreferences, saveProgress } from './storage'
import { geometry } from './readingSettings'
import { palette } from './readingThemes'
import ReaderSettings from './ReaderSettings'
import './reader.css'

function Arrow({ right = false }) {
  return <svg width="22" height="22" viewBox="0 0 24 24" fill="none" aria-hidden="true"
    stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
    <path d={right ? 'M9 5l7 7-7 7' : 'M15 5l-7 7 7 7'} />
  </svg>
}

function Navigation({ status, go }) {
  const { page, total, percent } = status
  const [preview, setPreview] = useState(null)
  const dragging = useRef(false)
  const value = preview ?? page

  function finish(event) {
    if (!dragging.current) return
    dragging.current = false
    setPreview(null)
    if (event.type === 'pointerup') go(event.currentTarget.valueAsNumber)
  }

  return <footer className="reader-bar">
    <div className="page-info">
      <span>Página {value + 1} de {total}</span>
      <span>{percent}%</span>
    </div>
    <div className="page-controls">
      <button aria-label="Página anterior" disabled={page === 0} onClick={() => go(page - 1)}><Arrow /></button>
      <input type="range" min="0" max={total - 1} value={value} disabled={total === 1}
        aria-label="Ir para página" aria-valuetext={`Página ${value + 1} de ${total}`}
        onPointerDown={event => {
          if (!event.isPrimary || event.button !== 0) return
          event.currentTarget.setPointerCapture(event.pointerId)
          dragging.current = true
        }}
        onPointerUp={finish} onPointerCancel={finish} onLostPointerCapture={finish}
        onChange={event => {
          const next = event.target.valueAsNumber
          if (dragging.current) setPreview(next)
          else go(next)
        }} />
      <button aria-label="Próxima página" disabled={page === total - 1} onClick={() => go(page + 1)}><Arrow right /></button>
    </div>
  </footer>
}

function selected() {
  return !window.getSelection().isCollapsed
}

export default function Reader({ book, onClose }) {

  const flow = useRef(null)
  const navigate = useRef(null)
  const gesture = useRef(null)
  const [visible, setVisible] = useState(false)
  const [status, setStatus] = useState(null)
  const [error, setError] = useState(false)

  const [panel, setPanel] = useState(false)
  const [preferences, setPreferences] = useState(book.preferences)
  const [saveError, setSaveError] = useState(false)
  const { appearance, text, layout: composition } = preferences.settings
  const colors = useMemo(() => palette(appearance), [appearance])
  useLayoutEffect(() => {
    const meta = document.querySelector('meta[name="theme-color"]')
    const original = meta.content
    meta.content = colors.paper
    document.documentElement.style.setProperty('--app-background', colors.paper)
    return () => {
      document.documentElement.style.removeProperty('--app-background')
      meta.content = original
    }
  }, [colors.paper])

  const [styles, setStyles] = useState(null)
  const opened = useRef(false)
  const [view,setView] = useState(null)
  const reading = useMemo(() => readingFlow(book),[book])
  const initial = useMemo(() => reading.locate(book.progress?.position,book.progress?.image),[reading,book])
  const positionRef = useRef(initial)
  const pending = useRef(null)
  const saved = useRef(book.preferences)
  const owner = useRef(book.readerOwner)
  const link = useRef(book.sync && {...book.sync,rev:book.progress?.rev})
  const language = typeof book.language === 'string' && book.language.trim() || 'pt-BR'
  const paragraphs = useMemo(() => <Editorial book={book} blocks={reading.blocks} />, [book,reading])

  function flush() {
    if (!pending.current) return
    const data = pending.current
    pending.current = null
    savePreferences(data,owner.current,saved.current).then(() => { saved.current = data; setSaveError(false) }, () => setSaveError(true))
  }

  function update(data) {
    pending.current = data
    setPreferences(data)
  }

  useEffect(() => {
    if (!pending.current) return
    const timer = setTimeout(flush, 280)
    return () => clearTimeout(timer)
  }, [preferences])

  useEffect(() => {
    function persistWhenHidden() {
      if (document.hidden) flush()
    }
    document.addEventListener('visibilitychange', persistWhenHidden)
    window.addEventListener('pagehide', flush)
    return () => {
      document.removeEventListener('visibilitychange', persistWhenHidden)
      window.removeEventListener('pagehide', flush)
      flush()
    }
  }, [])

  const loaded = useRef(false)
  useEffect(() => {
    let active = true
    const timer = setTimeout(async () => {
      const next = geometry(text, composition)
      try {
        await document.fonts.load(next['--weight'] + ' 20px ' + text.font, 'Leitura – ação')
        await document.fonts.ready
      } catch {
        next['--font'] = 'Georgia, serif'
      }
      if (active) {
        loaded.current = true
        setStyles(previous => {
          const same = previous && Object.keys(next).every(key => previous[key] === next[key])
          return same ? previous : next
        })
      }
    }, loaded.current ? 130 : 0)
    return () => { active = false; clearTimeout(timer) }
  }, [text, composition])

  useLayoutEffect(() => {
    if (!styles) return
    const element = flow.current
    let position = positionRef.current
    let width, height

    function layout() {
      if (!element.clientWidth || !element.clientHeight) return
      if (width === element.clientWidth && height === element.clientHeight) return
      width = element.clientWidth
      height = element.clientHeight
      element.style.setProperty('--page-height',height+'px')
      const { total, display, pageAt, startOf } = measure(element, reading)
      let page = pageAt(position)

      function show(save) {
        display(page)
        const source = reading.source(position)
        const percent = page === total - 1 ? 100 : Math.floor(source.position * 100 / book.text.length)
        setStatus({ page, total, percent, source })
        const anchor = !opened.current && book.progress ? book.progress : source
        if (save) saveProgress(book.id, anchor.position, percent, anchor.image,link.current,book.text.length,opened.current || !book.progress).catch(() => setError(true))
      }

      // Apenas a navegação explícita substitui a referência textual.
      navigate.current = (target, relative = false) => {
        const offset = typeof target === 'object' ? reading.locate(target.position, target.image) : null
        const next = offset !== null ? pageAt(offset) : relative ? page + target : target
        if (next === page || next < 0 || next >= total) return
        page = next
        position = offset ?? startOf(page)
        positionRef.current = position
        show(true)
      }
      show(!opened.current)
      opened.current = true
    }

    function keydown(event) {
      if (event.target.closest('dialog')) return
      if (event.defaultPrevented || event.altKey || event.metaKey || event.ctrlKey) return
      if (event.key === 'Escape') {
        setVisible(false)
        return
      }
      if (event.target.closest('button,input,select,textarea,[contenteditable]') || selected()) return
      if (event.shiftKey && event.key !== ' ') return
      if (event.key === 'Enter') {
        if (!event.repeat) setVisible(value => !value)
      } else if (['ArrowRight', 'PageDown', 'ArrowLeft', 'PageUp', ' '].includes(event.key)) {
        const back = event.shiftKey || event.key === 'ArrowLeft' || event.key === 'PageUp'
        navigate.current?.(back ? -1 : 1, true)
      } else return
      event.preventDefault()
    }

    const observer = new ResizeObserver(layout)
    observer.observe(element)
    layout()
    window.addEventListener('keydown', keydown)
    return () => {
      observer.disconnect()
      window.removeEventListener('keydown', keydown)
    }
  }, [book, styles, reading])

  function begin(event) {
    if (!event.isPrimary || event.button !== 0 || selected() || window.visualViewport?.scale > 1) return
    gesture.current = { id: event.pointerId, x: event.clientX, y: event.clientY, time: event.timeStamp }
  }

  function end(event) {
    const start = gesture.current
    gesture.current = null
    if (!start || start.id !== event.pointerId || selected()) return
    const dx = event.clientX - start.x
    const dy = event.clientY - start.y
    const duration = event.timeStamp - start.time
    const rect = event.currentTarget.getBoundingClientRect()
    const x = start.x - rect.left
    let direction
    if (Math.hypot(dx, dy) <= 9 && duration < 420) {
      if (event.target.closest('[data-position]')) return
      const image = event.target.closest('img[data-index]')
      if (image) {
        setView({ blob: reading.blocks[image.dataset.index].blob })
        return
      }
      if (x >= rect.width * .25 && x <= rect.width * .75) {
        setVisible(value => !value)
        return
      }
      direction = x < rect.width / 2 ? -1 : 1
    } else {
      if (event.pointerType !== 'touch' || duration > 800 || x < 20 || x > rect.width - 20 ||
          Math.abs(dx) < 50 || Math.abs(dx) < Math.abs(dy) * 1.6) return
      direction = dx < 0 ? 1 : -1
    }
    setVisible(false)
    navigate.current?.(direction, true)
  }

  return <main className="reader" data-grain={appearance.grain} style={{ ...colors.style, ...styles }} onPointerDownCapture={() => { gesture.current = null }}>
    <article tabIndex={0} style={{ visibility: styles ? undefined : "hidden" }} aria-label={book.title} aria-keyshortcuts="Enter"
      aria-description="Pressione Enter para mostrar ou ocultar os controles de leitura."
      onClick={event => {
        const link = event.target.closest('[data-position]')
        if (link) {
          event.currentTarget.focus({preventScroll:true})
          navigate.current?.({position:Number(link.dataset.position), image:link.dataset.image})
        }
      }}
      onPointerDown={begin} onPointerUp={end} onPointerCancel={() => { gesture.current = null }}>
      <div className="page-window"><div className="flow" data-breaks={book.chapters ? true : undefined} lang={language} ref={flow}>{paragraphs}</div></div>
    </article>
    {status && composition.footer !== 'immersive' &&
      <div className={'page-info resting ' + composition.footer} aria-live="polite">
        {composition.footer === 'editorial' ? status.page + 1 : <>
          <span>Página {status.page + 1} de {status.total}</span>
          <span>{status.percent}%</span>
        </>}
      </div>}
    {visible && status && <>
      <header className="reader-bar">
        <button aria-label="Voltar à biblioteca" onClick={onClose}><Arrow /></button>
        <span title={book.title}>{book.title}</span>
        {book.format !== 'epub' && <button className="original" aria-label="Ver página original" title="Ver página original"
          aria-haspopup="dialog" onClick={() => setView(status.source)}>PDF</button>}
        <button className="appearance" aria-label="Aparência da leitura" aria-haspopup="dialog"
          onClick={event => {
            event.currentTarget.focus()
            setPanel(true)
          }}>Aa</button>
      </header>
      <Navigation key={status.total} status={status} go={page => navigate.current(page)} />
    </>}
    {view && <Viewer book={book} view={view} close={() => setView(null)} />}
    {panel && <ReaderSettings preferences={preferences} update={update} colors={colors}
      saveError={saveError} close={() => { flush(); setPanel(false) }} />}
    {saveError && !panel && <small role="alert">Não foi possível salvar as preferências.</small>}
    {error && <small role="alert">Não foi possível salvar o progresso.</small>}
  </main>
}
