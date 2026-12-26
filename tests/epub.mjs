// node tests/epub.mjs [Alice.epub] [dist-anterior] [Pride.epub] com playwright-core no NODE_PATH
import { createRequire } from 'node:module'
import { createServer } from 'node:http'
import { readFile, readdir } from 'node:fs/promises'
import { Buffer } from 'node:buffer'
import process from 'node:process'
import assert from 'node:assert/strict'
import { ZipWriter, Uint8ArrayReader, Uint8ArrayWriter } from '@zip.js/zip.js'

const {chromium,webkit} = createRequire(import.meta.url)('playwright-core')
const [, , real, old] = process.argv
let dir = old || 'dist'
const server = createServer(async (req,res) => {
  try {
    const path = new URL(req.url,'http://localhost').pathname
    if (path === '/parser') return res.writeHead(200,{'Content-Type':'text/html'}).end('<input type="file">')
    const mime = {js:'text/javascript',mjs:'text/javascript',css:'text/css',woff2:'font/woff2',html:'text/html'}
    const bytes = await readFile(dir+(path === '/' ? '/index.html' : path))
    res.setHeader('Content-Type',path === '/' ? 'text/html' : mime[path.split('.').pop()] || 'application/octet-stream')
    res.end(bytes)
  } catch { res.writeHead(404).end() }
})
server.listen(0,'127.0.0.1')
const engine = process.env.WEBKIT ? webkit : chromium
const context = await engine.launchPersistentContext('',{
  channel:engine === chromium && !process.env.CHROMIUM ? 'msedge' : undefined, viewport:{width:390,height:844}
})
let page
const remote = []
context.on('request',r => { if (/^https?:\/\/(?!127\.)/.test(r.url())) remote.push(r.url()) })
async function open() {
  page = await context.newPage()
  page.setDefaultTimeout(9000)
  page.on('pageerror',e=>console.log(e.message))
  await page.goto('http://127.0.0.1:'+server.address().port)
  await page.waitForSelector('.library')
}
async function upload(name,buffer,expected) {
  await page.locator('input[type=file]').first().setInputFiles({name,buffer,mimeType:'application/octet-stream'})
  await page.waitForFunction(() => !document.querySelector('[role=status]') && document.querySelector('.volume,[role=alert]'))
  const error = await page.locator('[role=alert]').allTextContents()
  if (expected) assert.match(error.join(' '),expected)
  else assert.deepEqual(error,[])
}
async function fixture(mode) {
  const two = mode === 'two'
  const writer = new ZipWriter(new Uint8ArrayWriter(),{useWebWorkers:false})
  const files = {
    mimetype:'application/epub+zip',
    'META-INF/container.xml':'<container><rootfile full-path="O/b.opf"/></container>',
    'O/b.opf':'<package version="'+(two?'2.0':'3.0')+'"><metadata xmlns:dc="urn:dc">'+
      (two?'':'<dc:title>Teste</dc:title><dc:creator>Ana</dc:creator>')+
      (mode==='fixed'?'<meta property="rendition:layout">pre-paginated</meta>':'')+
      '</metadata><manifest><item id="a" href="a" media-type="application/xhtml+xml"/><item id="z" href="z%20z" media-type="application/xhtml+xml"/>'+
      '<item id="pic" href="../p.svg" media-type="image/svg+xml" '+(two?'':'properties="cover-image"')+'/>'+
      '<item id="t" href="toc" '+(two?'media-type="application/x-dtbncx+xml"':'properties="nav"')+'/></manifest><spine toc="t"><itemref idref="z"/><itemref idref="a"/></spine></package>',
    'O/toc':two?'<ncx><navPoint><navLabel>Fim</navLabel><content src="a#fim"/></navPoint></ncx>':'<nav xmlns:epub="http://www.idpf.org/2007/ops" epub:type="toc"><a href="a#fim">Fim</a></nav>',
    'O/z z':'<html xmlns="http://www.w3.org/1999/xhtml"><body><h1>Começo</h1><h3>Sub</h3><p><strong>B</strong> <em>I</em><br/><a href="a#fim">Nota</a></p>'+
      '<script>window.bad=1</script><iframe src="https://example.org/x"/><a href="javascript:alert(1)">texto</a>'+
      '<figure><img src="../p.svg" onload="window.bad=1"/><figcaption>Legenda</figcaption></figure><blockquote>Citação</blockquote><ol><li>Item</li></ol><table><tr><td>T</td><td>D</td></tr></table><p>H<sub>2</sub>O<sup>1</sup></p><hr/>'+
      '<p>Este livro tem muitas páginas para testar a leitura.</p>'.repeat(120)+'</body></html>',
    'O/a':'<body><aside role="doc-footnote" id="fim">Fim</aside></body>',
    'p.svg':'<svg xmlns="http://www.w3.org/2000/svg" width="80" height="40" onload="alert(1)"><script>alert(1)</script><rect fill="red" width="80" height="40"/></svg>',
    'META-INF/encryption.xml':'<encryption><EncryptedData><EncryptionMethod Algorithm="'+(mode==='drm'?'aes':'http://www.idpf.org/2008/embedding')+'"/></EncryptedData></encryption>'
  }
  if (mode==='missing') delete files['O/a']
  if (mode==='empty') files['O/z z'] = files['O/a'] = '<body><script>bad()</script></body>'
  if (mode==='large') files.pad = Buffer.alloc(33*1024*1024)
  for (const [name,data] of Object.entries(files)) await writer.add(name,new Uint8ArrayReader(Buffer.from(data)))
  return Buffer.from(await writer.close())
}
function pdf() {
  const stream = 'BT /F1 14 Tf 30 760 Td 18 TL '+Array.from({length:38},(_,i)=>'(' + i + ' Original text for reading progress and pagination.) Tj T*').join(' ')+' ET'
  const objects = ['<</Type/Catalog/Pages 2 0 R>>','<</Type/Pages/Kids[3 0 R]/Count 1>>','<</Type/Page/Parent 2 0 R/MediaBox[0 0 600 800]/Resources<</Font<</F1 4 0 R>>>>/Contents 5 0 R>>','<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>','<</Length '+stream.length+'>>\nstream\n'+stream+'\nendstream']
  let data = '%PDF-1.4\n', table = 'xref\n0 6\n0000000000 65535 f \n'
  objects.forEach((s,i)=>{table+=String(data.length).padStart(10,'0')+' 00000 n \n';data+=(i+1)+' 0 obj\n'+s+'\nendobj\n'})
  return Buffer.from(data+table+'trailer\n<</Size 6/Root 1 0 R>>\nstartxref\n'+data.length+'\n%%EOF')
}
const position = () => page.evaluate(()=>JSON.parse(localStorage['lume:'+localStorage['lume:last']]).position)
async function read(title) {
  await page.locator('.volume').filter({hasText:title}).first().click()
  await page.waitForSelector('.flow')
}
try {
  if (engine === webkit) {
    dir = 'dist'
    page = context.pages()[0]
    await page.goto('http://127.0.0.1:'+server.address().port+'/parser')
    const chunk = (await readdir('dist/assets')).find(name=>name.startsWith('epub-'))
    for (const buffer of [await fixture(),await fixture('two'),...real ? [await readFile(real)] : []]) {
      await page.locator('input').setInputFiles({name:'Teste.epub',buffer,mimeType:'application/epub+zip'})
      const size = await page.evaluate(async url=>{
        const {extractBook} = await import(url)
        const book = await extractBook(document.querySelector('input').files[0])
        return book.text.length
      },'/assets/'+chunk)
      assert(size>5000)
      console.log('WebKit',size)
    }
    await page.close()
    await open()
    await page.setViewportSize({width:320,height:568})
    await accountChecks()
    assert.deepEqual(remote,[])
  } else if (process.env.DEVICES) await twoDevices()
  else await integration()
} finally { await context.close(); server.close() }

async function integration() {
  await open()
  console.log('sw',await page.evaluate(()=>!!navigator.serviceWorker))
  await page.evaluate(()=>navigator.serviceWorker.ready.then(()=>true))
  await upload('Anterior.pdf',pdf())
  await read('Anterior')
  await page.keyboard.press('ArrowRight')
  const saved = await position()
  assert(saved>0)
  if (!old) {
    await page.reload()
    await page.waitForSelector('.volume img')
    await accountChecks()
    await read('Anterior')
    assert.equal(saved,await position())
  }
  await page.evaluate(()=>{localStorage['lume:reader-settings:v1']=JSON.stringify({settings:{layout:{horizontal:32}},profiles:[{name:'Meu',settings:{}}]})})
  if (old) {
    dir = 'dist'
    await page.evaluate(async () => {
      const reg = await navigator.serviceWorker.ready
      await reg.update()
      const next = reg.installing || reg.waiting
      if (!next) throw new Error('Nenhuma atualização encontrada')
      while (next.state === 'installing') {
        await new Promise(resolve => next.addEventListener('statechange',resolve,{once:true}))
      }
      if (next.state !== 'installed') throw new Error(next.state)
      const changed = new Promise(resolve => navigator.serviceWorker.addEventListener('controllerchange',resolve,{once:true}))
      next.postMessage('UPDATE_LUME',[new MessageChannel().port2])
      await changed
    })
  }
  await context.setOffline(true)
  await page.reload()
  await page.locator('.account-link').click()
  await page.getByText(/Sem conexão para verificar/).waitFor()
  await page.keyboard.press('Escape')
  await read('Anterior')
  assert.equal(saved,await position())
  await page.reload()
  await page.waitForSelector('.volume img')
  console.log('PDF',saved)
  const data = await fixture()
  await upload('bad.txt',data,/Selecione/)
  await upload('bad.epub',Buffer.from('invalid'),/inválido/)
  await upload('bad.epub',data.subarray(0,-80),/corrompido/)
  for (const [mode,re] of [['empty',/sem texto/],['missing',/ausente/],['drm',/DRM/],['fixed',/fixo/],['large',/grande/]]) await upload('bad.epub',await fixture(mode),re)
  await upload('Dois.epub',await fixture('two'))
  await upload('Teste.epub',data)
  const books = await page.evaluate(async () => {
    const get = request => new Promise(resolve=>{request.onsuccess=()=>resolve(request.result)})
    const db = await get(indexedDB.open('lume'))
    const result = await get(db.transaction('books').objectStore('books').getAll())
    db.close()
    return result.filter(b=>b.format==='epub').map(b=>[b.title,b.toc[0].position,b.text.indexOf('Fim'),b.chapters[0].path])
  })
  assert.equal(books.length,2)
  for (const [,target,expected,path] of books) {
    assert.equal(target,expected)
    assert.equal(path,'O/z z')
  }
  await read('Teste')
  for (const selector of ['h2','h3','strong','em','.quote','.caption','.list','.row','sub','sup','.separator','.footnote','.reference']) assert.equal(await page.locator('.flow '+selector).count(),1,selector)
  await page.waitForFunction(()=>document.querySelector('figure img')?.naturalWidth===80)
  assert.equal(await page.evaluate(()=>window.bad),undefined)
  await page.locator('figure img').click()
  await page.waitForSelector('.viewer img')
  await page.locator('.viewer button').last().click()
  await page.locator('.reference').click()
  assert(await position()>5000)
  const end = await position()
  for (const [width,height] of [[320,568],[430,932],[1280,800],[844,390],[390,844]]) {
    await page.setViewportSize({width,height})
    await page.waitForTimeout(250)
    assert.equal(end,await position())
    assert(await page.evaluate(()=>{const r=document.querySelector('.footnote').getBoundingClientRect();return r.x>=0 && r.x<innerWidth && r.y>=0 && r.y<innerHeight}))
  }
  await page.locator('article').press('Enter')
  assert.equal(await page.locator('.original').count(),0)
  await page.locator('.appearance').click()
  const choose = name => page.getByRole('button',{name,exact:true}).first().click()
  for (const name of ['Papel branco','E-Ink clássico','Noturno','OLED','Orgânica']) await choose(name)
  await page.getByText('Perfis de leitura',{exact:true}).click()
  await choose('Livro impresso')
  for (const name of ['Texto','Georgia','Aumentar fonte','Layout','Compactas']) await choose(name)
  await page.getByRole('slider',{name:'Entrelinha'}).press('ArrowRight')
  await page.locator('.settings input[type=checkbox]').first().click()
  await choose('Imersivo')
  await choose('Fechar ajustes')
  await page.waitForTimeout(550)
  assert.equal(await page.locator('.resting').count(),0)
  assert.equal(await position(),end)
  const prefs = await page.evaluate(()=>JSON.parse(localStorage['lume:reader-settings:v1']))
  assert.equal(prefs.profiles[0].name,'Meu')
  assert.equal(prefs.settings.text.font,'Georgia')
  assert.equal(prefs.settings.layout.horizontal,16)
  await page.close()
  await open()
  await read('Teste')
  assert.equal(end,await position())
  await page.reload()
  await read('Dois')
  await page.reload()
  await page.getByRole('button',{name:'Opções de Dois'}).click()
  await choose('Renomear livro')
  await page.locator('dialog input').fill('Novo')
  await choose('Salvar')
  await page.getByRole('button',{name:'Opções de Novo'}).click()
  await choose('Excluir livro')
  await page.locator('dialog[open] .remove').click()
  await page.waitForFunction(()=>document.querySelectorAll('.volume').length===2)
  await read('Anterior')
  assert.equal(saved,await position())
  await page.reload()
  if (real) {
    await upload('Alice.epub',await readFile(real))
    await read('Alice')
    console.log('Alice',await page.locator('figure').count())
    if (process.argv[4]) {
      await page.reload()
      await upload('Pride.epub',await readFile(process.argv[4]))
      await read('Pride')
      console.log('Pride',await page.locator('figure').count())
    }
  }
  assert.deepEqual(remote,[])
  console.log('OK')
}

async function accountChecks() {
  let account = null
  let reads = 0
  await page.route('**/api/**',route=>{
    const path = new URL(route.request().url()).pathname
    if (path === '/api/auth/sign-out') {
      account = null
      return route.fulfill({json:{success:true}})
    }
    if (path !== '/api/me') return route.fulfill({status:503,json:{}})
    reads++
    return route.fulfill({status:account ? 200 : 401,json:account || {error:'guest'}})
  })
  assert(reads<=1)
  const show = () => page.locator('.account-link').click()
  await show()
  await page.getByText('Modo visitante').waitFor()
  await page.getByText('Continuar com Google').click()
  await page.getByText(/temporariamente indisponível/).waitFor()
  await page.getByText('Continuar sem conta').click()
  for (const name of ['Ana','Bia']) {
    account = {id:name,name,email:name+'@example.test'}
    await show()
    await page.getByText(account.email).waitFor()
    await page.getByText('Sair da conta').click()
    await page.getByText('Modo visitante').waitFor()
    assert.equal(await page.locator('.identity').count(),0)
    await page.keyboard.press('Escape')
  }
  await page.unroute('**/api/**')
}

async function twoDevices() {
  const {exchange} = await import('../server/sync.js')
  const {getPlatformProxy,unstable_splitSqlQuery} = await import('wrangler')
  const {env:{DB},dispose} = await getPlatformProxy({environment:'local',persist:false,remoteBindings:false,envFiles:[]})
  const browser = await chromium.launch({channel:process.env.CHROMIUM ? undefined : 'msedge'})
  try {
    for (const name of ['0001_initial_schema','0002_google_auth','0003_sync']) {
      const sql = await readFile('migrations/'+name+'.sql','utf8')
      await DB.batch(unstable_splitSqlQuery(sql).map(statement=>DB.prepare(statement)))
    }
    for (const id of ['A','B']) await DB.prepare(
      'INSERT INTO users(id,name,email,created_at,updated_at) VALUES(?,?,?,1,1)'
    ).bind(id,id,id+'@example.test').run()
    const url = 'http://127.0.0.1:'+server.address().port
    const data = await fixture()
    async function device(width,owner) {
      const device = await browser.newContext({viewport:{width,height:810}})
      const tab = await device.newPage()
      tab.setDefaultTimeout(8000)
      tab.on('pageerror',err=>console.log(err.message))
      await tab.route('**/api/**',async route=>{
        const req = route.request()
        if (req.url().endsWith('/me')) return route.fulfill({status:owner ? 200 : 401,json:{id:owner,email:owner+'@example.test',name:owner}})
        if (req.url().endsWith('/sign-out')) {
          owner = null
          return route.fulfill({json:{success:true}})
        }
        assert.equal(req.headers()['x-lume-account'],owner)
        const {cursor,changes} = req.postDataJSON()
        assert(!JSON.stringify(changes).includes('Este livro tem muitas'))
        await route.fulfill({json:await exchange(DB,owner,cursor,changes)})
      })
      await tab.goto(url)
      if (owner) await tab.getByText('Sincronizado',{exact:false}).first().waitFor()
      return {tab,device,login:async id=>{
        owner = id
        await tab.locator('.account-link').click()
        await tab.getByText(id+'@example.test').waitFor()
        await tab.keyboard.press('Escape')
      }}
    }
    const a = await device(1050,null)
    page = a.tab
    await upload('Teste.epub',data)
    await upload('Local.pdf',pdf())
    await a.login('A')
    await page.getByText('Adicionar livros locais à conta').waitFor()
    await page.locator('.sync-panel label').filter({hasText:'Teste'}).click()
    await page.getByText('Adicionar selecionados').click()
    await page.waitForSelector('.availability',{state:'attached'})
    await page.waitForFunction(()=>document.querySelectorAll('.volume .availability').length===1)
    await read('Teste')
    await page.keyboard.press('ArrowRight')
    const saved = await position()
    assert(saved>0)
    await page.keyboard.press('Enter')
    await page.locator('.appearance').click()
    const choose = name=>page.getByRole('button',{name,exact:true}).first().click()
    await choose('Noturno')
    await page.getByText('Perfis de leitura',{exact:true}).click()
    await page.getByLabel('Nome do perfil').fill('Meu perfil')
    await choose('Salvar perfil')
    await choose('Fechar ajustes')
    await page.waitForTimeout(450)
    await page.reload()
    const flush = async tab=>{
      await tab.getByText('Sincronizar agora').click()
      await tab.waitForFunction(()=>document.querySelector('.sync-summary')?.textContent.includes('Sincronizado'))
    }
    await flush(page)
    const b = await device(340,'A')
    page = b.tab
    await page.locator('.volume .availability').waitFor()
    assert.equal(await page.locator('.volume').count(),1)
    await page.locator('.volume').click()
    await page.getByText(/arquivo ainda/).waitFor()
    await page.locator('dialog[open] .primary').click()
    page.once('dialog',popup=>popup.dismiss())
    await upload('Outro.pdf',pdf())
    assert.equal(await page.locator('.volume .availability').count(),1)
    await page.locator('.volume').click()
    await page.locator('dialog[open] .primary').click()
    await upload('Arquivo.epub',data)
    await page.waitForFunction(()=>document.querySelector('.volume') && !document.querySelector('.availability'))
    await read('Teste')
    assert.equal(await position(),saved)
    await page.keyboard.press('Enter')
    await page.locator('.appearance').click()
    await page.getByRole('button',{name:'Noturno',exact:true,pressed:true}).waitFor()
    await page.getByText('Perfis de leitura',{exact:true}).click()
    await page.getByText('Meu perfil',{exact:true}).waitFor()
    await page.getByRole('button',{name:'Fechar ajustes'}).click()
    await page.reload()
    await read('Teste')
    await b.device.setOffline(true)
    for (let i=0;i<4;i++) await page.keyboard.press('ArrowRight')
    const offline = await position()
    assert(offline>saved)
    await page.reload()
    await read('Teste')
    assert.equal(await position(),offline)
    page = a.tab
    await read('Teste')
    await page.keyboard.press('ArrowLeft')
    assert.equal(await position(),0)
    await page.reload()
    await flush(page)
    await b.device.setOffline(false)
    page = b.tab
    await page.reload()
    await flush(page)
    await page.getByText(/Duas posições/).waitFor()
    await page.getByText(/Na conta ·/).click()
    await read('Teste')
    assert.equal(await position(),0)
    await page.reload()
    await b.login('B')
    await page.waitForFunction(()=>!document.querySelector('.volume'))
    await b.login('A')
    await page.waitForSelector('.volume')
    await page.getByRole('button',{name:'Opções de Teste'}).click()
    await page.getByText('Remover da conta',{exact:true}).click()
    await page.locator('dialog[open] .remove').click()
    await flush(page)
    await flush(a.tab)
    await a.tab.getByText(/Removido da conta/).waitFor()
    await a.tab.locator('.volume').filter({hasText:'Teste'}).click()
    await a.tab.waitForSelector('.flow')
    console.log('Duas bibliotecas isoladas, posição',saved,'offline',offline,'OK')
  } finally {
    await browser.close()
    await dispose()
  }
}
