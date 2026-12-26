import { useEffect, useRef, useState } from 'react'

import { selectAccount } from './sync'

const messages = {
  loading:'Conferindo a sessão…',
  login:'Abrindo o Google…',
  logout:'Encerrando a sessão…',
  error:'A entrada foi cancelada ou falhou. Tente novamente.',
  offline:'Sem conexão para verificar a sessão. Conecte-se à internet para entrar ou sair.',
  unavailable:'A conta está temporariamente indisponível. Tente novamente mais tarde.',
  expired:'Sua sessão terminou. Entre novamente quando quiser.',
  guest:'Modo visitante',
  connected:'Conta conectada',
  failedLogout:'Não foi possível confirmar a saída. Reconecte-se e tente sair novamente.',
}

function Avatar({user}) {
  const [broken,setBroken] = useState(false)
  if (!broken && user.image?.startsWith('https://lh3.googleusercontent.com/')) {
    return <img alt="" width="48" height="48" referrerPolicy="no-referrer"
      src={user.image} onError={()=>setBroken(true)} />
  }
  return <span aria-hidden="true">{user.name.trim().split(/\s+/).slice(0,2).map(word=>word[0]).join('').toUpperCase()}</span>
}

export default function Account() {
  const dialog = useRef(null)
  const pending = useRef(null)
  const connected = useRef(false)
  const channel = useRef(null)
  const [user,setUser] = useState(null)
  const [state,setState] = useState(()=>new URLSearchParams(location.search).get('login') === 'error' ? 'error' : 'guest')
  const busy = ['loading','login','logout'].includes(state)

  async function check(action = 'loading') {
    pending.current?.abort()
    const controller = new AbortController()
    pending.current = controller
    setUser(null)
    if (!navigator.onLine) return setState('offline')
    setState(action)
    const timer = setTimeout(()=>controller.abort(),12000)
    try {
      const path = {login:'auth/sign-in/social',logout:'auth/sign-out',loading:'me'}[action]
      const result = await fetch('/api/'+path,{
        method:action === 'loading' ? 'GET' : 'POST',
        cache:'no-store',signal:controller.signal,
      })
      if (pending.current !== controller) return
      if (result.status === 401) {
        selectAccount('')
        setState(connected.current ? 'expired' : 'guest')
        connected.current = false
        return
      }
      if (!result.ok) throw new Error()
      const data = await result.json()
      if (pending.current !== controller) return
      if (action === 'login') {
        const destination = new URL(data.url)
        if (destination.origin !== 'https://accounts.google.com') throw new Error()
        window.location.assign(destination.href)
        return
      }
      if (action === 'logout') {
        selectAccount('')
        connected.current = false
        channel.current?.postMessage('changed')
        setState('guest')
        return
      }
      if (!data.id || !data.email || !data.name) throw new Error()
      connected.current = true
      selectAccount(data.id)
      setUser(data)
      setState('connected')
    } catch {
      if (pending.current === controller) {
        setState(action === 'logout' ? 'failedLogout' : navigator.onLine ? 'unavailable' : 'offline')
      }
    } finally {
      clearTimeout(timer)
    }
  }

  useEffect(()=>{
    const element = dialog.current
    if ('BroadcastChannel' in window) {
      channel.current = new BroadcastChannel('lume-account')
      channel.current.onmessage = refresh
    }
    function hide() {
      pending.current?.abort()
      pending.current = null
      setUser(null)
    }
    function refresh() {
      if (element.open && !document.hidden) check()
      else hide()
    }
    const result = new URLSearchParams(location.search).get('login')
    if (result === 'error' || result === 'ok') {
      history.replaceState(history.state,'','/')
      element.showModal()
      if (result === 'ok') {
        channel.current?.postMessage('changed')
        queueMicrotask(refresh)
      }
    }
    window.addEventListener('offline',refresh)
    window.addEventListener('online',refresh)
    window.addEventListener('pagehide',hide)
    window.addEventListener('pageshow',refresh)
    document.addEventListener('visibilitychange',refresh)
    return ()=>{
      hide()
      channel.current?.close()
      channel.current = null
      window.removeEventListener('offline',refresh)
      window.removeEventListener('online',refresh)
      window.removeEventListener('pagehide',hide)
      window.removeEventListener('pageshow',refresh)
      document.removeEventListener('visibilitychange',refresh)
    }
  },[])

  return <>
    <button className="account-link" onClick={()=>{
      dialog.current.showModal()
      check()
    }}>Conta</button>
    <dialog ref={dialog} className="account" aria-labelledby="account-title" onClose={()=>{
      pending.current?.abort()
      pending.current = null
      setUser(null)
    }}>
      <h2 id="account-title">Conta Lume</h2>
      <p aria-live="polite">{messages[state]}</p>
      {user && <div className="identity">
        <Avatar user={user} />
        <div><strong>{user.name}</strong><br/>{user.email}</div>
      </div>}
      <p>{user ? 'Sua conta identifica você no Lume.' : 'Ao entrar com o Google pela primeira vez, o Lume cria seu perfil com nome, e-mail e foto.'}</p>
      <p>A conta sincroniza títulos, progresso, preferências e perfis. PDFs, EPUBs e capas ficam neste navegador. Pessoas no mesmo perfil do navegador compartilham o armazenamento local.</p>
      {user || state === 'failedLogout' ?
        <button className="primary" onClick={()=>check('logout')}>Sair da conta</button> :
        <button className="primary" disabled={busy || state === 'offline'} onClick={()=>check('login')}>Continuar com Google</button>}
      <button onClick={()=>dialog.current.close()}>{user || state === 'failedLogout' || busy ? 'Voltar à biblioteca' : 'Continuar sem conta'}</button>
    </dialog>
  </>
}
