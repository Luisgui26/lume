import { formatHex, oklab, wcagContrast } from 'culori'

function theme(name, paper, ink, secondary, surface, texture = 1.5) {
  return { name, paper, ink, secondary, surface, control: ink, texture }
}

export const themes = {
  natural: theme('Papel natural', '#e8e5dc', '#292925', '#62615a', '#f0eee6'),
  eink: theme('E-Ink clássico', '#e2e1dc', '#242522', '#585953', '#ecebe7', 0.5),
  white: theme('Papel branco', '#f5f5f2', '#242424', '#60605d', '#fafaf8', 0),
  warm: theme('Papel quente', '#efe3cb', '#332b21', '#665847', '#f6eddc'),
  antique: theme('Livro antigo', '#e8dcc2', '#392f24', '#665846', '#f1e6cf', 2),
  graphite: theme('Grafite', '#252624', '#d5d4ce', '#aaa9a3', '#30312e', 0.5),
  night: theme('Noturno', '#171717', '#bdb5a5', '#a9a293', '#21201f', 0),
  oled: theme('OLED', '#000000', '#babab6', '#999996', '#101010', 0),
}

export function strongest(paper) {
  return wcagContrast(paper, '#000') > wcagContrast(paper, '#fff') ? '#000000' : '#ffffff'
}

// Conserva a tonalidade e aproxima apenas o necessário do extremo de maior contraste.
function readable(paper, ink, target) {
  if (wcagContrast(paper, ink) >= target) return ink
  const end = strongest(paper)
  if (wcagContrast(paper, end) <= target) return end
  const color = oklab(ink)
  const limit = oklab(end).l
  for (let i = 1; i < 40; i++) {
    const next = formatHex({ ...color, l: color.l + (limit - color.l) * i / 40 })
    if (wcagContrast(paper, next) >= target) return next
  }
  return end
}

export function palette(settings) {
  const { temperature, light, intensity, texture } = settings
  const custom = settings.theme === 'custom'
  const base = custom ? settings : themes[settings.theme]
  const warmth = (temperature - 50) / 50
  const brightness = (light - 50) / 50
  const background = oklab(base.paper)
  const dark = strongest(base.paper) === '#ffffff'
  function adjust(hex, delta, tint) {
    if (!delta && !warmth) return hex
    const c = oklab(hex)
    return formatHex({ ...c, l: c.l + delta, b: c.b + warmth * tint, a: c.a + warmth * tint / 4 })
  }
  const paper = base.paper === '#000000' && brightness <= 0 ? base.paper :
    adjust(base.paper, brightness * (dark ? .13 : .15), dark ? .018 : .055)
  const shift = (intensity - 50) / 50 * (dark ? .18 : -.15)
  let ink = adjust(base.ink, shift, .018)
  if (!custom && (shift || brightness || warmth)) ink = readable(paper, ink, 7.1)
  const surface = custom ? paper : adjust(base.surface, oklab(paper).l - background.l, dark ? .018 : .055)
  const control = readable(surface, base.control ?? strongest(paper), 7)
  const secondary = readable(paper, base.secondary ?? control, 4.8)
  return {
    ratio: wcagContrast(paper, ink), paper, ink,
    style: {
      '--paper': paper, '--ink': ink, '--surface-color': surface, '--control': control,
      '--reader-muted': secondary, '--panel-muted': readable(surface, secondary, 4.6),
      '--grain': texture / 100, colorScheme: strongest(paper) === '#ffffff' ? 'dark' : 'light',
    },
  }
}
