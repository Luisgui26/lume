import { useRef, useState } from 'react'
import { exportTransfer, readTransfer, restoreTransfer } from './readingTransfer'

export default function Transfer({ run, busy, refresh }) {
  const input = useRef(null)
  const dialog = useRef(null)
  const [incoming, setIncoming] = useState(null)
  const [message, setMessage] = useState('')

  function select(event) {
    const file = event.target.files[0]
    event.target.value = ''
    if (!file) return
    setMessage('')
    run('Verificando arquivo…', async () => {
      setIncoming(await readTransfer(file))
      dialog.current.showModal()
    })
  }

  function restore() {
    dialog.current.close()
    run('Conferindo os livros…', async () => {
      try {
        setMessage(await restoreTransfer(incoming))
      } finally {
        await refresh()
      }
    })
  }

  return <details className="transfer">
    <summary>Transferir dados de leitura</summary>
    <p>Guarde o arquivo JSON e os livros originais separadamente. No destino, adicione os livros antes de importar o JSON.</p>
    <button disabled={busy} onClick={() => run('Preparando arquivo…', exportTransfer)}>
      Exportar progresso e configurações
    </button>
    <button disabled={busy} onClick={() => input.current.click()}>Importar progresso e configurações</button>
    <input ref={input} type="file" hidden accept=".json,application/json" onChange={select} />
    {message && <p aria-live="polite">{message}</p>}
    <dialog ref={dialog} aria-labelledby="transfer-title" onClose={() => setIncoming(null)}>
      <h2 id="transfer-title">Importar dados?</h2>
      <p>As configurações atuais serão substituídas. Seus perfis e progressos mais recentes serão preservados.</p>
      <button onClick={() => dialog.current.close()}>Cancelar</button>
      <button className="primary" disabled={busy} onClick={restore}>Importar</button>
    </dialog>
  </details>
}
