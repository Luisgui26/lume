import { useEffect, useRef, useState } from 'react'
import { updatePdfText, changeExtraction, deleteBook, getBook, getBooks, getPreferences, getProgress, renameBook, saveBook, savePreview } from './storage'
import { updateAvailable, applyUpdate } from './offline'
import Transfer from './Transfer'
import Account from './Account'
import { account, edit, record } from './sync'
import { addMetadata, compatible, findLocal, identifyFile, identifyText } from './catalog'
import SyncPanel from './SyncPanel'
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
      {book.remoteOnly && <button onClick={() => choose('attach')}>Importar arquivo deste livro</button>}
      <button onClick={() => choose('rename')}>Renomear livro</button>
      {!book.remoteOnly && book.format === 'pdf' && <button onClick={() => choose('refresh')}>Atualizar texto do PDF</button>}
      {!book.remoteOnly && book.format !== 'epub' && book.extractionVersion < 2 && <button onClick={() => choose('enhance')}>Aprimorar extração</button>}
      {!book.remoteOnly && book.format !== 'epub' && book.extractionVersion >= 2 && <button onClick={() => choose('restore')}>Restaurar texto simples</button>}
      {book.owner && !book.archived && <button className="danger" onClick={()=>choose('remove')}>Remover da conta</button>}
      {book.archived && <button onClick={()=>choose('recover')}>Recolocar na conta</button>}
      {!book.remoteOnly && <button className="danger" onClick={() => choose('delete')}>
        {book.owner ? 'Remover arquivo deste dispositivo' : 'Excluir livro'}</button>}
    </div>
  </>
}

function BookDialog({ choice, close, confirm }) {
  const dialog = useRef(null)
  const [title, setTitle] = useState(choice.book.title)
  const {action,book} = choice
  const rename = action === 'rename'
  const attach = action === 'attach'
  const remove = action === 'remove'
  const recover = action === 'recover'
  const heading = rename ? 'Renomear livro' : attach ? book.title : remove ? 'Remover da conta?' :
    recover ? 'Recolocar na conta?' : book.owner ? 'Remover arquivo local?' : 'Excluir livro?'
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
      <h2 id="dialog-title">{heading}</h2>
      {rename ? <label>Título do livro
        <input required maxLength={500} value={title} onChange={event => setTitle(event.target.value)} />
      </label> : attach ? <p>Este livro está na sua biblioteca, mas o arquivo ainda não está disponível neste dispositivo.</p> :
        remove ? <p>“{title}” sairá da conta. Os arquivos locais continuarão acessíveis e o progresso ficará guardado para recuperação.</p> :
        recover ? <p>O livro voltará à conta com o último progresso disponível.</p> :
        book.owner ? <p>O arquivo e a capa serão removidos daqui. Guarde seu original. Os dados sincronizados ficam na conta.</p> :
        <p>“{title}” e seu progresso de leitura serão removidos da biblioteca local.</p>}
      <div>
        <button type="button" onClick={close}>Cancelar</button>
        <button className={rename ? 'primary' : 'primary remove'} disabled={rename && !title.trim()}>
          {rename ? 'Salvar' : attach ? 'Importar arquivo deste livro' : remove ? 'Remover da conta' :
            recover ? 'Recolocar na conta' : book.owner ? 'Remover arquivo' : 'Excluir livro'}
        </button>
      </div>
    </form>
  </dialog>
}

export default function Library({ onOpen }) {
  const input = useRef(null)
  const target = useRef(null)
  const owner = account()
  const refresh = async () => setBooks(await getBooks())
  const [allBooks, setBooks] = useState([])
  const books = allBooks.filter(item=>!item.owner || item.owner === owner)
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

  const recent = books.find(book => book.progress && !book.remoteOnly && !book.archived)
  const missing = books.find(book => book.cover === undefined && !book.remoteOnly)?.id

  useEffect(() => {
    let active = true
    getBooks().then(list => {
      if (active) setBooks(list)
    }).catch(() => {
      if (active) setError('Não foi possível acessar a biblioteca local.')
    }).finally(() => {
      if (active) setBusy('')
    })
    const reload = ()=>getBooks().then(list=>{ if (active) setBooks(list) }).catch(()=>setError('Confira o espaço no navegador.'))
    window.addEventListener('lume-catalog',reload)
    return () => { active = false; window.removeEventListener('lume-catalog',reload) }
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
    const expected = target.current
    target.current = null
    if (!file || owner !== account()) return
    run('Importando livro…', async () => {
      const extension = file.name.toLowerCase().split('.').pop()
      const format = file.name.includes('.') ? extension :
        ({'application/pdf':'pdf','application/epub+zip':'epub'})[file.type]
      if (!['pdf','epub'].includes(format)) throw new Error('Selecione um arquivo .pdf ou .epub.')
      let hash
      if (owner) {
        hash = await identifyFile(file)
        if (owner !== account()) throw new Error('A conta mudou.')
        if (expected && hash !== expected.hash &&
            !window.confirm('Arquivo diferente do livro escolhido. Importar como outro livro?')) return
        if (await findLocal(owner,hash)) throw new Error('Este arquivo já está neste dispositivo para esta conta.')
        if (record('b:'+hash).value === null && !window.confirm('Livro removido da conta. Guardar uma cópia local para poder recolocá-lo?')) return
      }
      const { extractBook } = await (format === 'epub' ? import('./epub') : import('./pdf'))
      const book = await extractBook(file, setBusy)
      setBusy('Salvando livro…')
      const textHash = owner ? await identifyText(book) : undefined
      if (owner !== account()) throw new Error('A conta mudou.')
      const entry = await saveBook({ ...book, format, owner:owner || undefined,hash,textHash })
      if (owner) addMetadata(owner,entry,file)
      if (entry.warning) setError(entry.warning)
      await refresh()
    })
  }

  function open(id) {
    const entry = books.find(item=>item.id===id)
    if (entry?.owner && entry.owner !== account()) return
    if (entry?.remoteOnly) return setChoice({action:'attach',book:entry})
    run('Abrindo livro…', async () => {
      const book = await getBook(id)
      if (!book) throw new Error('Livro indisponível. Atualize a biblioteca.')
      let progress = await getProgress(id,book.sync)
      if (book.sync && progress?.textHash && !compatible(progress,book)) {
        if (!window.confirm('A extração mudou. Abrir no percentual aproximado ('+progress.percent+'%)? Cancelar mantém a posição salva.')) return
        progress = {...progress,position:Math.min(book.text.length-1,Math.floor(book.text.length*progress.percent/100)),image:undefined}
      }
      const preferences = await getPreferences(owner)
      if (account() === owner) onOpen({ ...book, readerOwner:owner, progress,preferences })
    })
  }

  function manage(choice) {
    const { action, book } = choice
    if (!['enhance','restore','refresh'].includes(action)) return setChoice(choice)
    run('Atualizando extração…', async () => {
      const current = await getBook(book.id)
      if (!current) throw new Error('Livro indisponível.')
      let extraction
      if (action === 'refresh') {
        const { extractBook } = await import('./pdf')
        const { text } = await extractBook(current.file,setBusy,current,true)
        const textHash = current.owner ? await identifyText({text}) : undefined
        if (account() !== owner) return
        await updatePdfText(current,text,textHash)
        setBooks(await getBooks())
        return
      }
      if (action === 'enhance') {
        const { extractBook } = await import('./pdf')
        extraction = await extractBook(current.file,setBusy,current)
      }
      if (account() !== owner) return
      await changeExtraction(current,extraction)
      setBooks(await getBooks())
    })
  }

  function confirm(title) {
    const { book, action } = choice
    setChoice(null)
    if (book.owner && book.owner !== account()) return
    if (action === 'attach') {
      target.current = book
      input.current.click()
      return
    }
    run('Atualizando biblioteca…', async () => {
      if (action === 'rename') {
        await renameBook(book,title)
      } else if (action === 'remove') {
        edit('b:'+book.hash,null,owner)
      } else if (action === 'recover') {
        const current = await getBook(book.id)
        if (!current) throw new Error('Confira o arquivo local.')
        edit('b:'+book.hash,{title:book.title,author:book.author || null,format:book.format,
          size:current.file.size,version:book.version,imported:book.importedAt},owner)
      } else {
        await deleteBook(book.id)
      }
      await refresh()
    })
  }

  const add = () => { target.current = null; input.current.click() }
  return <main className="library">
    <header>
      <h1>
        <svg width="34" height="36" viewBox="0 0 36 36" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <circle cx="18" cy="17" r="8" fill="#f4b793" stroke="none"/>
          <path d="M18 5V2M9 9 6 6M27 9l3-3M2 16l4 1M34 16l-4 1M3 21q9-1 15 5 6-6 15-5M2 26q8-1 16 6 7-7 16-6"/>
        </svg>
        Lume
      </h1>
      <Account />
      <input hidden ref={input} type="file" accept=".pdf,.epub,application/pdf,application/epub+zip" onChange={importFile} />
      <button className="add" disabled={!!busy} onClick={add} aria-label="Adicionar livro">
        <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true">
          <path d="M3 10h14M10 3v14" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
        </svg>
        <span>Adicionar livro</span>
      </button>
    </header>
    <SyncPanel key={owner} books={books} run={run} busy={!!busy} refresh={refresh} />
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
      <h2>Minha biblioteca <span className="count">{books.length}</span></h2>
      <ul>{books.map(book => <li key={book.id}>
        <button className="volume" disabled={!!busy} onClick={() => open(book.id)} title={book.title}>
          <Cover book={book} />
          <span className="title">{book.title}</span>
          {book.remoteOnly && <span className="availability">Importar arquivo · {book.format.toUpperCase()} · {book.progress?.percent ?? 0}%</span>}
          {book.archived && <span className="availability">Removido da conta · cópia local</span>}
          {owner && !book.owner && <span className="availability">Somente local</span>}
          {book.author && <span className="author">{book.author}</span>}
        </button>
        <div className="details">
          <Progress book={book} />
          <Options book={book} busy={!!busy} open={open} manage={manage} />
        </div>
      </li>)}</ul>
    </section> : !busy && <section className="empty">
      <svg width="240" height="158" viewBox="0 0 240 158" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <g stroke="none">
          <ellipse cx="120" cy="137" rx="94" ry="6" fill="#e8e5da"/>
          <circle cx="122" cy="72" r="45" fill="#f8c7a6"/>
          <path fill="#c2d7c4" d="M58 113Q21 101 19 72Q45 75 58 113M51 90Q30 68 48 48Q64 62 51 90M184 112Q192 68 224 66Q218 99 184 112M183 88Q171 63 193 43Q204 68 183 88"/>
        </g>
        <path d="M32 85q10 14 32 27M48 62q0 19 9 36M210 80l-31 34M190 59l-9 41"/>
        <path fill="#96b6a4" d="M54 80q33-4 66 17 36-23 68-17l23 49q-48-6-91 11-37-15-91-11Z"/>
        <path fill="#fffdf5" d="M59 73q34-5 61 17 27-21 62-17l21 49q-48-5-83 13-35-18-83-13Z"/>
        <path d="M120 91v43M66 85q20-1 41 11M62 95q24 0 44 11M57 105q27 0 40 7M134 96q17-11 40-11M134 106q20-11 44-11M135 116q10-7 25-9" strokeWidth="1.3"/>
        <path fill="#e3977d" d="m160 121 9 23 5-7 9 4-10-21Z"/>
        <path d="M121 14V5M94 21l-5-8M148 21l5-9M71 42l-8-5M171 42l8-6"/>
      </svg>
      <h2>Sua biblioteca começa aqui</h2>
      <p>Escolha um PDF ou EPUB do seu dispositivo para começar a ler.</p>
      <button className="primary" onClick={add}>Importar primeiro livro</button>
    </section>}
    <Transfer run={run} busy={!!busy} refresh={async () => setBooks(await getBooks())} />
    {choice && (!choice.book.owner || choice.book.owner === owner) && <BookDialog choice={choice} close={() => setChoice(null)} confirm={confirm} />}
  </main>
}
