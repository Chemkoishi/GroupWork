import { build } from 'esbuild'
import { readFileSync, writeFileSync, existsSync } from 'node:fs'
import { Resvg } from '@resvg/resvg-js'
import pngToIco from 'png-to-ico'
for (const [icon, source] of Object.entries({
  chat: 'openai',
  codex: 'codex-color',
  agy: 'antigravity-color',
  gemini: 'gemini-color',
  antigravity: 'antigravity-color',
})) {
  const svg = readFileSync('node_modules/@lobehub/icons-static-svg/icons/' + source + '.svg', 'utf8')
  writeFileSync('public/' + icon + '.svg', svg.replaceAll('1em"', '100%"'))
}
const sizes = [16, 24, 32, 48, 64, 128, 256].map((width) =>
  new Resvg(readFileSync('public/logo.svg'), { fitTo: { mode: 'width', value: width } }).render().asPng(),
)
writeFileSync('win/logo.ico', await pngToIco(sizes))
await build({
  entryPoints: ['src/import-worker.js'],
  outfile: 'public/import-worker.js',
  bundle: true,
  format: 'esm',
  minify: true,
  target: 'es2022',
  legalComments: 'eof',
})
await build({
  entryPoints: ['src/app.jsx'],
  outfile: 'public/app.js',
  bundle: true,
  format: 'esm',
  jsx: 'automatic',
  minify: true,
  target: 'es2022',
  define: { 'process.env.NODE_ENV': '"production"' },
  legalComments: 'eof',
  logLevel: 'info',
})
