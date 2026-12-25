import { useEffect, useRef, useState } from 'react'
import { changeExtraction, deleteBook, getBook, getBooks, getPreferences, getProgress, renameBook, saveBook, savePreview } from './storage'
import { updateAvailable, applyUpdate } from './offline'
import Transfer from './Transfer'
import Account from './Account'
import './library.css'

function Cover({ book }) {
  const image = useRef(null)
  useEffect(() => {
    if (!book.cover) return
    const url = URL.createObjectURL(book.cover)
    image.current.src = url
    return () => URL.revokeObjectURL(url)
  }, [book.cover])

  return <span className="cover" aria-hidden="true">
    {book.cover ? <img ref={image} alt="" loading="lazy" /> :
      <span className="cloth" data-tone={book.id.charCodeAt(0) % 3}><span>{book.title}</span></span>}
  </span>
}

function Progress({ book }) {
  const percent = book.progress?.percent ?? 0
  return <span className="completion">
    <span aria-hidden="true"><span style={{ width: percent + '%' }} /></span>
    {percent}%
  </span>
}

function Options({ book, open, manage, busy }) {
  const menu = useRef(null)
  function position(event) {
    const rect = event.currentTarget.getBoundingClientRect()
    const style = menu.current.style
    style.left = Math.max(10, rect.right - 196) + 'px'
    style.top = Math.max(8, rect.bottom + 254 > window.innerHeight ? rect.top - 248 : rect.bottom) + 'px'
  }
  function choose(action) {
    menu.current.hidePopover()
    if (action === 'open') open(book.id)
    else manage({ action, book })
  }
  return <>
    <button className="options" disabled={busy} aria-label={'Opções de ' + book.title}
      popoverTarget={'options-' + book.id} onClick={position}>
      <svg width="22" height="20" viewBox="0 0 22 20" fill="currentColor" aria-hidden="true">
        {[4, 11, 18].map(x => <circle key={x} cx={x} cy="10" r="1.6" />)}
      </svg>
    </button>
    <div className="actions" ref={menu} popover="auto" id={'options-' + book.id}>
      <button onClick={() => choose('open')}>Abrir livro</button>
      <button onClick={() => choose('rename')}>Renomear livro</button>
      {book.format !== 'epub' && book.extractionVersion < 2 && <button onClick={() => choose('enhance')}>Aprimorar extração</button>}
      {book.format !== 'epub' && book.extractionVersion >= 2 && <button onClick={() => choose('restore')}>Restaurar texto simples</button>}
      <button className="danger" onClick={() => choose('delete')}>Excluir livro</button>
    </div>
  </>
}

function BookDialog({ choice, close, confirm }) {
  const dialog = useRef(null)
  const [title, setTitle] = useState(choice.book.title)
  const rename = choice.action === 'rename'
  useEffect(() => {
    const element = dialog.current
    element.showModal()
    element.querySelector('input')?.select()
    return () => element.close()
  }, [])
  return <dialog ref={dialog} aria-labelledby="dialog-title" onCancel={close}>
    <form onSubmit={event => {
      event.preventDefault()
      confirm(title.trim())
    }}>
      <h2 id="dialog-title">{rename ? 'Renomear livro' : 'Excluir livro?'}</h2>
      {rename ? <label>Título do livro
        <input required value={title} onChange={event => setTitle(event.target.value)} />
      </label> : <p>“{title}” e seu progresso de leitura serão removidos da biblioteca local.</p>}
      <div>
        <button type="button" onClick={close}>Cancelar</button>
        <button className={rename ? 'primary' : 'primary remove'} disabled={rename && !title.trim()}>
          {rename ? 'Salvar' : 'Excluir livro'}
        </button>
      </div>
    </form>
  </dialog>
}

export default function Library({ onOpen }) {
  const input = useRef(null)
  const [books, setBooks] = useState([])
  const [busy, setBusy] = useState('Carregando biblioteca…')
  const [error, setError] = useState('')
  const [choice, setChoice] = useState(null)
  const [available, setAvailable] = useState(updateAvailable)
  useEffect(() => {
    const notify = () => setAvailable(updateAvailable())
    window.addEventListener('lume-update', notify)
    notify()
    return () => window.removeEventListener('lume-update', notify)
  }, [])

  function upgrade() {
    run('Atualizando o Lume…', async () => {
      await applyUpdate()
      window.location.reload()
    })
  }

  const recent = books.find(book => book.progress)
  const missing = books.find(book => book.cover === undefined)?.id

  useEffect(() => {
    let active = true
    getBooks().then(list => {
      if (active) setBooks(list)
    }).catch(() => {
      if (active) setError('Não foi possível acessar a biblioteca local.')
    }).finally(() => {
      if (active) setBusy('')
    })
    return () => { active = false }
  }, [])

  // undefined indica um livro antigo. null indica que a capa alternativa já foi escolhida.
  useEffect(() => {
    if (!missing) return
    let active = true
    const timer = setTimeout(async () => {
      let details = { cover: null }
      try {
        const { existingPreview } = await import('./pdf')
        const book = await getBook(missing)
        if (!active) return
        details = await existingPreview(book.file)
      } catch {
        // A capa é opcional, inclusive para PDFs antigos que não abrem mais.
      }
      if (!active) return
      await savePreview(missing, details).catch(() => {})
      setBooks(list => list.map(item => item.id === missing ? { ...item, ...details } : item))
    }, 250)
    return () => { active = false; clearTimeout(timer) }
  }, [missing])

  async function run(message, action) {
    if (busy) return
    setBusy(message)
    setError('')
    try {
      await action()
    } catch (err) {
      if (err?.name === 'QuotaExceededError') setError('Espaço insuficiente no dispositivo.')
      else if (err?.name === 'PasswordException') setError('PDFs protegidos por senha ainda não são compatíveis.')
      else if (err?.name === 'InvalidPDFException') setError('Não foi possível abrir o PDF. Verifique se o arquivo está completo.')
      else setError(err?.name === 'Error' ? err.message : 'Falha na operação. Verifique o arquivo e o armazenamento local.')
    } finally {
      setBusy('')
    }
  }

  function importFile(event) {
    const file = event.target.files[0]
    event.target.value = ''
    if (!file) return
    run('Importando livro…', async () => {
      const extension = file.name.toLowerCase().split('.').pop()
      const format = file.name.includes('.') ? extension :
        ({'application/pdf':'pdf','application/epub+zip':'epub'})[file.type]
      if (!['pdf','epub'].includes(format)) throw new Error('Selecione um arquivo .pdf ou .epub.')
      const { extractBook } = await (format === 'epub' ? import('./epub') : import('./pdf'))
      const book = await extractBook(file, setBusy)
      setBusy('Salvando livro…')
      const entry = await saveBook({ ...book, format })
      if (entry.warning) setError(entry.warning)
      setBooks(list => [entry, ...list])
    })
  }

  function open(id) {
    run('Abrindo livro…', async () => {
      const book = await getBook(id)
      if (!book) throw new Error('Livro indisponível. Atualize a biblioteca.')
      onOpen({ ...book, progress: await getProgress(id), preferences: await getPreferences() })
    })
  }

  function manage(choice) {
    const { action, book } = choice
    if (!['enhance','restore'].includes(action)) return setChoice(choice)
    run('Atualizando extração…', async () => {
      const current = await getBook(book.id)
      if (!current) throw new Error('Livro indisponível.')
      let extraction
      if (action === 'enhance') {
        const { extractBook } = await import('./pdf')
        extraction = await extractBook(current.file,setBusy,current)
      }
      await changeExtraction(current,extraction)
      setBooks(await getBooks())
    })
  }

  function confirm(title) {
    const { book, action } = choice
    setChoice(null)
    run('Atualizando biblioteca…', async () => {
      if (action === 'rename') {
        await renameBook(book.id, title)
        setBooks(list => list.map(item => item.id === book.id ? { ...item, title } : item))
      } else {
        await deleteBook(book.id)
        setBooks(list => list.filter(item => item.id !== book.id))
      }
    })
  }

  const add = () => input.current.click()
  return <main className="library">
    <header>
      <h1>Lume</h1>
      <Account />
      <input hidden ref={input} type="file" accept=".pdf,.epub,application/pdf,application/epub+zip" onChange={importFile} />
      <button className="add" disabled={!!busy} onClick={add} aria-label="Adicionar livro">
        <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true">
          <path d="M3 10h14M10 3v14" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
        </svg>
        <span>Adicionar livro</span>
      </button>
    </header>
    {available && <div className="update">
      Uma nova versão do Lume está disponível.
      <button disabled={!!busy} onClick={upgrade}>Atualizar</button>
    </div>}
    {busy && <p role="status">{busy}</p>}
    {error && <p role="alert">{error}</p>}
    {recent && <section className="recent" aria-label="Continuar lendo">
      <Cover book={recent} />
      <div>
        <h2 title={recent.title}>{recent.title}</h2>
        {recent.author && <p>{recent.author}</p>}
        <Progress book={recent} />
        <button className="primary" disabled={!!busy} onClick={() => open(recent.id)}>Continuar lendo</button>
      </div>
    </section>}
    {books.length ? <section className="collection">
      <h2>Minha biblioteca</h2>
      <ul>{books.map(book => <li key={book.id}>
        <button className="volume" disabled={!!busy} onClick={() => open(book.id)} title={book.title}>
          <Cover book={book} />
          <span className="title">{book.title}</span>
          {book.author && <span className="author">{book.author}</span>}
        </button>
        <div className="details">
          <Progress book={book} />
          <Options book={book} busy={!!busy} open={open} manage={manage} />
        </div>
      </li>)}</ul>
    </section> : !busy && <section className="empty">
      <svg width="52" height="48" viewBox="0 0 52 48" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" aria-hidden="true">
        <path d="M26 13Q17 6 4 9V37Q17 34 26 41Q35 34 48 37V9Q35 6 26 13V41M32 15Q36 12 42 13M32 21Q36 18 42 19"/>
      </svg>
      <h2>Sua biblioteca começa aqui</h2>
      <p>Escolha um PDF ou EPUB do seu dispositivo para começar a ler.</p>
      <button className="primary" onClick={add}>Importar primeiro livro</button>
    </section>}
    <Transfer run={run} busy={!!busy} refresh={async () => setBooks(await getBooks())} />
    {choice && <BookDialog choice={choice} close={() => setChoice(null)} confirm={confirm} />}
  </main>
}
