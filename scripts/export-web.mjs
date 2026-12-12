import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { copyFile, readFile, writeFile, readdir, stat } from 'node:fs/promises'
import path from 'node:path'

execFileSync('pnpm', ['exec', 'expo', 'export', '--platform', 'web', '--max-workers', '1'], {
  env: { ...process.env, APP_VARIANT: 'production', EXPO_NO_TELEMETRY: '1' },
  stdio: 'inherit',
})
const out = path.resolve('dist')
const file = (name) => path.join(out, name)
const icons = []
for (const size of [180, 192, 512]) {
  const src = '/touch-' + size + '.png'
  await copyFile('assets' + src, file(src))
  icons.push({ src, sizes: size + 'x' + size, type: 'image/png' })
}
await writeFile(
  file('manifest.webmanifest'),
  JSON.stringify({
    id: '/',
    name: 'Unbounded',
    short_name: 'Unbounded',
    start_url: '/',
    display: 'standalone',
    background_color: '#092534',
    theme_color: '#092534',
    orientation: 'portrait',
    icons,
  }),
)
const html = (await readFile(file('index.html'), 'utf8'))
  .replace(
    /<meta name="viewport".*?\/>/,
    '<meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no, viewport-fit=cover"/>',
  )
  .replace(
    '</head>',
    `  <meta name="theme-color" content="#092534">
    <meta name="apple-mobile-web-app-capable" content="yes">
    <meta name="apple-mobile-web-app-status-bar-style" content="black-translucent">
    <meta name="description" content="Carve across salt flats. Unfold a wing in the lee of a ridge. Two worlds of motion.">
    <link rel="manifest" href="/manifest.webmanifest">
    <link rel="icon" href="/touch-192.png">
    <link rel="apple-touch-icon" href="/touch-180.png">
    <style>body{margin:0;overscroll-behavior:none;background:#092534}#root{height:100dvh}</style>
  </head>`,
  )
  .replace(
    '</body>',
    `<script>if('serviceWorker' in navigator){navigator.serviceWorker.register('/sw.js').catch(e=>console.warn('Offline cache unavailable',e))}</script>
  </body>`,
  )
await writeFile(file('index.html'), html)
const assets = ['/']
const hash = createHash('sha256').update(html)
for (const name of (await readdir(out, { recursive: true })).sort()) {
  if (['sw.js', 'metadata.json', 'index.html', '_headers'].includes(name)) continue
  if (!(await stat(file(name))).isFile()) continue
  if (
    !/^(?:_expo\/static\/js\/web\/[\w.-]+\.js|assets\/[\w./-]+|touch-\d+\.png|manifest\.webmanifest)$/.test(
      name,
    )
  )
    throw Error('Unexpected public file ' + name)
  const data = await readFile(file(name))
  if (name.endsWith('.js') && data.includes('__unbounded'))
    throw Error('Development probe leaked into web release')
  hash.update(data)
  assets.push('/' + name)
}
const worker = await readFile('scripts/offline.js', 'utf8')
const id = hash.update(worker).digest('hex').slice(0, 14)
await writeFile(
  file('sw.js'),
  "const CACHE = 'unbounded-" + id + "'\nconst FILES = " + JSON.stringify(assets) + '\n' + worker,
)
await writeFile(
  file('_headers'),
  `/sw.js
  Cache-Control: no-cache
/
  Cache-Control: no-cache
/_expo/static/*
  Cache-Control: public, max-age=31536000, immutable
/*
  X-Content-Type-Options: nosniff
  Referrer-Policy: no-referrer
`,
)
console.log('Offline pack', id, assets.length, 'files')
