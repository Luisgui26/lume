import { useEffect, useState } from 'react'
import { account, configure, decide, info, summary, syncNow, updatePreferences, valueOf } from './sync'
import { associate } from './catalog'
import { getPreferences } from './storage'

export default function SyncPanel({books,run,busy,refresh}) {
  const [selected,setSelected] = useState([])
  const [show,setShow] = useState(false)
  const [,render] = useState(0)
  const owner = account()
  useEffect(()=>{
    const notify = ()=>render(n=>n+1)
    window.addEventListener('lume-sync',notify)
    return ()=>window.removeEventListener('lume-sync',notify)
  },[])
  if (!owner) return null
  const local = books.filter(b=>!b.owner)
  const {status,pending,conflicts} = summary()
  const {last,choice} = info()
  function add(list) {
    run('Identificando os arquivos…',async ()=>{
      try {
        for (const book of list) {
          await associate(book,owner)
          await new Promise(resolve=>setTimeout(resolve,10))
        }
        configure({choice:'selected'})
        setSelected([])
        setShow(false)
      } finally {
        await refresh()
        syncNow()
      }
    })
  }
  const prompt = local.length && !choice
  return <section className="sync-panel" aria-label="Sincronização">
    <div className="sync-summary">
      <span>{status}{pending ? ' · '+pending+' pendente(s)' : ''}
        {last && <small>Última sincronização em {new Date(last).toLocaleString('pt-BR')}</small>}
      </span>
      <button disabled={busy || status === 'Sincronizando…'} onClick={()=>syncNow()}>Sincronizar agora</button>
    </div>
    {!!local.length && <details open={!!prompt || show} onToggle={event=>setShow(event.currentTarget.open)}>
      <summary>Adicionar livros locais à conta</summary>
      <p>Envie apenas título, autor, formato, tamanho, identificadores e progresso. Arquivos e capas ficam aqui. Os livros desmarcados continuam locais e visíveis a visitantes.</p>
      {local.map(book=><label key={book.id}>
        <input type="checkbox" checked={selected.includes(book.id)} onChange={e=>setSelected(e.target.checked ?
          [...selected,book.id] : selected.filter(id=>id!==book.id))} /> {book.title}
      </label>)}
      <button disabled={busy} onClick={()=>add(local)}>Adicionar todos</button>
      <button disabled={busy || !selected.length} onClick={()=>add(local.filter(b=>selected.includes(b.id)))}>Adicionar selecionados</button>
      <button disabled={busy} onClick={()=>{ configure({choice:'local'}); setShow(false) }}>Manter só neste dispositivo</button>
    </details>}
    <details>
      <summary>Preferências da conta</summary>
      <p>A aparência e os perfis salvos durante a leitura com esta conta acompanham você. Para copiar também os ajustes de visitante, confirme abaixo.</p>
      <button disabled={busy} onClick={()=>run('Copiando ajustes…',async ()=>{
        const guest = await getPreferences('')
        if (window.confirm('Usar a aparência deste navegador na conta e copiar seus perfis? Os perfis de mesmo nome serão atualizados.')) {
          updatePreferences(owner,null,guest)
          syncNow()
        }
      })}>Copiar ajustes e perfis locais</button>
    </details>
    {conflicts.map(row=>{
      const hash = row.key.slice(2)
      const book = valueOf('b:'+hash)
      if (!book) return null
      return <div key={hash}>
        <strong>{book.title} · Duas posições de leitura</strong>
        <p>A leitura mudou nos dois dispositivos. Escolha o trecho que quer manter.</p>
        <button onClick={()=>decide(hash,true)}>Neste dispositivo · {row.value.percent}%</button>
        <button onClick={()=>decide(hash,false)}>Na conta · {row.conflict.value.percent}%</button>
      </div>
    })}
  </section>
}
