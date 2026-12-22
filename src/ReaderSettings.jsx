import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { defaults, fonts, limits, printed, sizes } from './readingSettings'
import { strongest, themes } from './readingThemes'
import './readerSettings.css'

const categories = { appearance: 'Aparência', text: 'Texto', layout: 'Layout' }
const margins = ['Compactas', 'Normais', 'Amplas']

function Choices({ label, value, options, change, preview }) {
  return <fieldset>
    <legend>{label}</legend>
    <div className="segments">
      {options.map(([key, name]) => <button key={key} aria-pressed={value === key}
        style={preview ? { fontFamily: fonts[key], fontSize: 16 } : undefined}
        onClick={() => change(key)}>{name}</button>)}
    </div>
  </fieldset>
}

function Slider({ name, title, value, change, unit = '', neutral = false }) {
  const [min, max, step] = limits[name]
  return <label className="adjust">
    <span>{title}<output>{value.toLocaleString('pt-BR')}{unit}</output></span>
    <input aria-label={title} type="range" min={min} max={max} step={step} value={value}
      onChange={e => change(e.target.valueAsNumber)} />
    {neutral && <small>Neutro em 50</small>}
  </label>
}

function Appearance({ settings, set, colors, slider }) {
  const custom = settings.theme === 'custom'
  const samples = { ...themes, custom: { ...settings, name: 'Personalizado' } }
  const ratio = colors.ratio
  return <>
    <div className="samples">
      {Object.entries(samples).map(([id, item]) => <button key={id}
        aria-pressed={settings.theme === id} onClick={() => settings.theme !== id && set({
          theme: id, texture: item.texture, temperature: 50, light: 50, intensity: 50,
        })}>
        <span aria-hidden="true" style={{ background: item.paper, color: item.ink }}>Aa</span>
        {item.name}
      </button>)}
    </div>
    {custom && <div className="custom-colors">
      <label>Fundo<input type="color" value={settings.paper} onChange={e => set({ paper: e.target.value })} /></label>
      <label>Texto<input type="color" value={settings.ink} onChange={e => set({ ink: e.target.value })} /></label>
    </div>}
    <div className="contrast">
      Contraste {ratio.toFixed(2).replace('.', ',')}:1
      {ratio < 7 && <div role="status">
        {ratio < 4.5 ? 'Contraste baixo, inferior a 4,5:1.' : 'Abaixo da meta de 7:1.'}
        {custom && <button onClick={() => set({ paper: colors.paper, ink: strongest(colors.paper), temperature: 50, light: 50, intensity: 50 })}>
          Maximizar contraste
        </button>}
      </div>}
    </div>
    {slider('temperature', 'Temperatura', '', true)}
    {slider('light', 'Luminosidade aparente', '', true)}
    {slider('intensity', 'Intensidade da tinta', '', true)}
    {slider('texture', 'Textura do papel', '%')}
    <Choices label="Estilo do papel" value={settings.grain}
      options={[['classic', 'Clássica'], ['organic', 'Orgânica']]} change={grain => set({ grain })} />
  </>
}

function TextControls({ settings, set, slider }) {
  const [desktop, setDesktop] = useState(() => matchMedia('(min-width: 760px)').matches)
  useEffect(() => {
    const query = matchMedia('(min-width: 760px)')
    const change = () => setDesktop(query.matches)
    query.addEventListener('change', change)
    return () => query.removeEventListener('change', change)
  }, [])
  const size = settings.size || (desktop ? sizes[settings.sizing].desktop : sizes[settings.sizing].mobile)
  return <>
    <Choices label="Fonte" value={settings.font} preview options={Object.keys(fonts).map(f => [f, f])}
      change={font => set({ font })} />
    <div className="size-line">
      Tamanho
      <button aria-label="Diminuir fonte" disabled={size <= limits.size[0]} onClick={() => set({ size: size - 1 })}>−</button>
      <output>{size} px</output>
      <button aria-label="Aumentar fonte" disabled={size >= limits.size[1]} onClick={() => set({ size: size + 1 })}>+</button>
    </div>
    {settings.font === 'Georgia' ?
      <Choices label="Peso" value={settings.weight >= 600 ? 650 : 400}
        options={[[400, 'Regular'], [650, 'Negrito']]} change={weight => set({ weight })} /> :
      <>{slider('weight', 'Peso da fonte')}
        <button onClick={() => set({ weight: defaults.text.weight })}>Restaurar peso (430)</button></>}
    <details>
      <summary>Espaçamentos avançados</summary>
      {slider('letters', 'Entre letras', ' em')}
      {slider('words', 'Entre palavras', ' em')}
    </details>
  </>
}

function Layout({ settings, set, slider }) {
  function choose(key, title, values, labels) {
    return <Choices label={title} value={settings[key]} change={value => set({ [key]: value })}
      options={values.map((value, i) => [value, labels[i]])} />
  }
  return <>
    {slider('leading', 'Entrelinha')}
    {choose('horizontal', 'Margens horizontais', [16, 24, 32], margins)}
    {choose('vertical', 'Margens verticais', [12, 20, 32], margins)}
    {choose('footer', 'Rodapé', ['digital', 'editorial', 'immersive'], ['Digital', 'Editorial', 'Imersivo'])}
    {choose('align', 'Alinhamento', ['left', 'justify'], ['À esquerda', 'Justificado'])}
    <label className="check">Hifenização automática
      <input type="checkbox" checked={settings.hyphens} onChange={e => set({ hyphens: e.target.checked })} />
    </label>
    <details>
      <summary>Composição avançada</summary>
      {choose('width', 'Largura máxima no computador', [55, 65, 75], ['Estreita', 'Normal', 'Ampla'])}
      {slider('indent', 'Recuo do parágrafo', ' em')}
      {slider('spacing', 'Entre parágrafos', ' em')}
    </details>
  </>
}

function Profiles({ preferences, update, confirm }) {
  const [name, setName] = useState('')
  const [message, setMessage] = useState('')
  const { settings, profiles } = preferences
  function save(list, feedback) {
    update({ settings, profiles: list })
    setMessage(feedback)
  }
  return <details>
    <summary>Perfis de leitura</summary>
    <button className="print-profile" onClick={() => {
      update({ profiles, settings: printed })
      setMessage('Livro impresso aplicado.')
    }}>Livro impresso</button>
    <form onSubmit={event => {
      event.preventDefault()
      save([...profiles, { name: name.trim(), settings }], 'Perfil salvo.')
      setName('')
    }}>
      <input aria-label="Nome do perfil" placeholder="Nome do perfil" maxLength={60}
        value={name} onChange={e => setName(e.target.value)} />
      <button disabled={!name.trim() || profiles.some(p => p.name === name.trim())}>Salvar perfil</button>
    </form>
    <div role="status">{message}</div>
    {profiles.map(profile => <div className="profile" key={profile.name}>
      <strong>{profile.name}</strong>
      <button onClick={() => {
        update({ settings: profile.settings, profiles })
        setMessage('Perfil aplicado.')
      }}>Aplicar</button>
      <button onClick={() => save(profiles.map(p => p === profile ? { ...p, settings } : p), 'Perfil atualizado.')}>Atualizar</button>
      <button onClick={() => confirm('Excluir o perfil “' + profile.name + '”?', () =>
        save(profiles.filter(p => p !== profile), 'Perfil excluído.'))}>Excluir</button>
    </div>)}
  </details>
}

function Modal({ children, close, ...props }) {
  const ref = useRef(null)
  useLayoutEffect(() => {
    const dialog = ref.current
    dialog.showModal()
    return () => dialog.close()
  }, [])
  return <dialog {...props} ref={ref} onCancel={e => { e.stopPropagation(); close() }}
    onClick={e => {
      if (e.target !== e.currentTarget) return
      const r = e.currentTarget.getBoundingClientRect()
      if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) close()
    }}>{children}</dialog>
}

export default function ReaderSettings({ preferences, update, colors, saveError, close }) {
  const [category, setCategory] = useState('appearance')
  const [question, setQuestion] = useState(null)
  const settings = preferences.settings[category]
  function replace(group) {
    update({ ...preferences, settings: { ...preferences.settings, [category]: group } })
  }
  function set(patch) {
    replace({ ...settings, ...patch })
  }
  function slider(name, title, unit, neutral) {
    return <Slider {...{ name, title, unit, neutral }} value={settings[name]} change={value => set({ [name]: value })} />
  }
  function confirm(label, action) {
    setQuestion({ label, action })
  }
  const Section = { appearance: Appearance, text: TextControls, layout: Layout }[category]
  return <Modal className="settings" aria-label="Aparência da leitura" close={close}>
    <div className="sheet-heading">
      <h2>Leitura</h2>
      <button aria-label="Fechar ajustes" onClick={close}>×</button>
    </div>
    <div className="categories">
      {Object.entries(categories).map(([key, name]) =>
        <button key={key} aria-pressed={key === category} onClick={() => setCategory(key)}>{name}</button>)}
    </div>
    {saveError && <div role="alert">Não foi possível salvar os ajustes.</div>}
    <div className="sheet-content" key={category}>
      <Section {...{ settings, set, colors, slider }} />
      <Profiles {...{ preferences, update, confirm }} />
      <details>
        <summary>Restaurar padrões</summary>
        <button onClick={() => replace(defaults[category])}>Restaurar {categories[category].toLowerCase()}</button>
        <button onClick={() => confirm('Restaurar todos os ajustes de leitura? Seus perfis serão mantidos.',
          () => update({ ...preferences, settings: defaults }))}>Restaurar tudo</button>
      </details>
    </div>
    {question && <Modal className="confirmation" aria-label={question.label} close={() => setQuestion(null)}>
      <p>{question.label}</p>
      <button onClick={() => setQuestion(null)}>Cancelar</button>
      <button onClick={() => { question.action(); setQuestion(null) }}>Confirmar</button>
    </Modal>}
  </Modal>
}
