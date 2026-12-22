import { themes } from './readingThemes.js'

export const fonts = {
  Literata: 'Literata, Georgia, serif',
  Georgia: 'Georgia, serif',
  Inter: 'Inter, sans-serif',
}

export const defaults = {
  appearance: {
    grain: 'classic', theme: 'natural', paper: themes.natural.paper, ink: themes.natural.ink,
    light: 50, temperature: 50, intensity: 50, texture: themes.natural.texture,
  },
  text: { font: 'Literata', sizing: 'standard', size: 0, weight: 430, letters: 0, words: 0 },
  layout: { footer: 'digital', leading: 1.6, horizontal: 24, vertical: 20, width: 65,
    indent: 1.3, spacing: 0, align: 'left', hyphens: true },
}

export const printed = {
  appearance: { ...defaults.appearance, theme: 'custom', paper: '#f1ebdd', ink: '#302c26', grain: 'organic' },
  text: { ...defaults.text, sizing: 'print', weight: 410 },
  layout: { ...defaults.layout, leading: 1.55, align: 'justify', footer: 'editorial' },
}

export const sizes = {
  standard: { mobile: 20, desktop: 22 },
  print: { mobile: 19, desktop: 21 },
}
export const limits = {
  light: [0, 100, 1], temperature: [0, 100, 1], intensity: [0, 100, 1], texture: [0, 5, .5],
  size: [14, 36, 1], weight: [350, 650, 10], letters: [-.01, .12, .01], words: [0, .2, .01],
  leading: [1.3, 2.2, .05], indent: [0, 2, .1], spacing: [0, 1.5, .1],
}
const choices = {
  sizing: Object.keys(sizes), grain: ['classic', 'organic'], footer: ['digital', 'editorial', 'immersive'],
  theme: [...Object.keys(themes), 'custom'], font: Object.keys(fonts),
  horizontal: [16, 24, 32], vertical: [12, 20, 32], width: [55, 65, 75],
  align: ['left', 'justify'], hyphens: [true, false],
}

function valid(key, value) {
  if (choices[key]) return choices[key].includes(value)
  if (key === 'paper' || key === 'ink') return typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value)
  if (key === 'size' && value === 0) return true
  const [min, max, step] = limits[key]
  return Number.isFinite(value) && value >= min && value <= max &&
    Math.abs(value / step - Math.round(value / step)) < .00001
}

export function validate(data) {
  const result = {}
  for (const [group, values] of Object.entries(defaults)) {
    result[group] = {}
    for (const [key, fallback] of Object.entries(values)) {
      const value = data?.[group]?.[key]
      result[group][key] = valid(key, value) ? value : fallback
    }
  }
  return result
}

export function geometry(text, layout) {
  return {
    '--font': fonts[text.font],
    '--weight': text.font === 'Georgia' ? (text.weight >= 600 ? 700 : 400) : text.weight,
    '--size': text.size ? text.size + 'px' : 'var(--auto-size)',
    '--mobile-size': sizes[text.sizing].mobile + 'px', '--desktop-size': sizes[text.sizing].desktop + 'px',
    '--letters': text.letters ? text.letters + 'em' : 'normal',
    '--words': text.words ? text.words + 'em' : 'normal',
    '--leading': layout.leading, '--margin': layout.horizontal + 'px',
    '--vertical': layout.vertical + 'px', '--measure': layout.width + 'ch',
    '--indent': layout.indent + 'em', '--spacing': layout.spacing + 'em',
    '--align': layout.align, '--hyphens': layout.hyphens ? 'auto' : 'none',
  }
}
