import { createHash } from 'node:crypto'
import { cpSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

function offlineBuild() {
  return {
    name: 'lume-offline',
    apply: 'build',
    writeBundle({ dir }) {
      for (const folder of ['cmaps', 'standard_fonts', 'wasm', 'iccs']) {
        cpSync(join('node_modules/pdfjs-dist', folder), join(dir, 'pdfjs', folder), { recursive: true })
      }
      const source = readFileSync('src/service-worker.js', 'utf8')
      const hash = createHash('sha256').update(source)
      const assets = []
      for (const file of readdirSync(dir, { recursive: true, withFileTypes: true })) {
        if (!file.isFile() || file.name === 'sw.js' || file.name.startsWith('LICENSE')) continue
        const path = join(file.parentPath, file.name)
        const url = '/' + relative(dir, path).replaceAll('\\', '/')
        if (!/^\/(assets\/|pdfjs\/|[^/]+\.(html|webmanifest|png|svg)$)/.test(url)) continue
        hash.update(url).update(readFileSync(path))
        assets.push(url === '/index.html' ? '/' : url)
      }
      if (!assets.includes('/') || !assets.some(url => url.includes('pdf.worker'))) {
        throw new Error('Precache incompleto. Verifique o HTML e o worker do PDF.js.')
      }
      const version = hash.digest('hex').slice(0, 20)
      writeFileSync(join(dir, 'sw.js'), source.replace('__VERSION__', version)
        .replace("'__ASSETS__'", JSON.stringify(assets)))
    },
  }
}

export default defineConfig({
  plugins: [react(), offlineBuild()],
  optimizeDeps: { include: ['pdfjs-dist'] },
})
