import test from 'node:test'
import assert from 'node:assert/strict'
import { readLines, structure } from '../src/editorial.js'
import { readingFlow } from '../src/pagination.js'

import { epubDisplayText } from '../src/epubFlow.js'

test('EPUB: Adobe small caps', () => {
  const text = 'vendo \uf774\uf776 e comendo um sandu\u00edche'
  const visible = epubDisplayText(text)
  assert.equal(visible,'vendo TV e comendo um sandu\u00edche')
  assert.equal(visible.length,text.length)
  assert.equal(epubDisplayText('TV \ue001 vendo  e'),'TV \ue001 vendo  e')
})

const viewport = { rotation:0, userUnit:1, convertToViewportPoint:(x,y) => [x,800-y] }
function item(str, y, height = 12, x = 60, fontName = 'normal') {
  return { str, height, width:str.length*6, transform:[height,0,0,height,x,y], hasEOL:true, fontName }
}

test('mantém o texto canônico e os estilos em índices UTF-16', () => {
  const fonts = new Map([['destaque',{bold:true,italic:true}]])
  const first = { ...item('Um 📖',700), hasEOL:false }
  const items = [first,item('livro',700,12,100,'destaque'),item('comple-',685),item('to',670),item('Fim',600)]
  const {text,lines} = readLines(items,viewport,null,fonts)
  assert.equal(text,'Um 📖 livro comple-to\nFim')
  const [run] = lines[0].runs
  assert.equal(text.slice(run.start,run.end),'livro')
  assert.ok(run.bold && run.italic)
})

test('distingue título, margens alternadas, notas, corpo e imagens', () => {
  const pages = Array.from({length:9},(_,i) => {
    const items = [
      i ? item(i%2 ? 'Prólogo' : 'Capítulo 1',762,10) : item('Prólogo',746,22,270),
      item('Um trecho comum que contém palavras suficientes para medir o corpo.',650),
      item('Prólogo',560),item('Figura 1',380,10,270),
      item('1 Uma nota.',88,9),item(['i','ii','iii','iv'][i] ?? String(i+1),25,10,290),
    ]
    const {lines,text} = readLines(items,viewport)
    return {page:i+1,lines,width:600,height:800,end:text.length,
      images:[{left:200,top:300,width:200,height:100}]}
  })
  const blocks = structure(pages)
  const count = type => blocks.filter(b => b.type === type).length
  assert.equal(count('heading'),1)
  assert.equal(count('header'),8)
  assert.equal(count('footer'),9)
  assert.equal(count('footnote'),9)
  assert.equal(count('paragraph'),18)
  assert.equal(count('image'),9)
  for (const [i,b] of blocks.entries()) {
    if (b.type === 'image') assert.equal(blocks[i+1].type,'caption')
  }
})

test('mapeia posições antigas, lacunas ocultas e várias imagens no mesmo índice', () => {
  const book = {text:'abc\nTopo\ndef',blocks:[
    {type:'paragraph',start:0,end:3},
    {type:'header',start:4,end:8},
    {type:'image',start:9,end:9},
    {type:'image',start:9,end:9},
    {type:'paragraph',start:9,end:12},
  ]}
  const flow = readingFlow(book)
  for (const position of [0,1,2,9,10,11]) assert.equal(flow.source(flow.locate(position)).position,position)
  assert.equal(flow.source(flow.locate(4)).position,2)
  assert.equal(flow.source(flow.locate(7)).position,9)
  for (const offset of [3,4]) {
    const {position,image} = flow.source(offset)
    assert.equal(flow.locate(position,image),offset)
  }
})

test('PDF com versaletes sem Unicode na fonte Times New Roman', () => {
  const fonts = new Map([['normal',{name:'AAAAAA+TimesNewRomanPSMT',widths:{3469:479.98047,3471:506.83594}}]])
  const items = [item('vendo',700,15),item('\0',700,15,96),item('\0',700,15,103.2),item('e comendo',700,15,116)]
  for (const part of items) part.hasEOL = false
  items[1].width = 7.199706750012206
  items[2].width = 7.60253878
  assert.equal(readLines(items,viewport,null,fonts).text,'vendo TV e comendo')
  assert.equal(readLines(items,viewport).text,'vendo \0\0 e comendo')
})
