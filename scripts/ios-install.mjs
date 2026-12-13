import { execFileSync } from 'node:child_process'
import QRCode from 'qrcode'
import { createHash, randomUUID } from 'node:crypto'
import { existsSync, readFileSync, realpathSync, writeFileSync } from 'node:fs'
import { open } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { homedir } from 'node:os'
import { join } from 'node:path'

const directory = join(homedir(), '.config/unbounded')

async function verifyInstall(page, metadata, checksum) {
  const { origin, pathname } = new URL(page)
  const id = pathname.split('/').pop()
  async function get(url) {
    if (new URL(url).origin !== origin || !url.includes(id)) throw Error()
    const result = await fetch(url, {
      redirect: 'error',
      headers: {
        'user-agent':
          'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1',
      },
      signal: AbortSignal.timeout(180_000),
    })
    if (!result.ok) throw Error()
    return result
  }

  // The install button appears only on the iPhone version of the page.
  const html = await (await get(page)).text()
  const link = html.match(/itms-services:[^"'<>\s]+/)?.[0]
  if (!link || !html.includes(metadata.name)) throw Error()
  const action = new URL(link.replaceAll('&amp;', '&'))
  if (action.searchParams.get('action') !== 'download-manifest') throw Error()
  const manifest = action.searchParams.get('url')
  const plist = await (await get(manifest)).text()
  const { items } = JSON.parse(
    execFileSync('plutil', ['-convert', 'json', '-o', '-', '--', '-'], {
      input: plist,
      encoding: 'utf8',
      stdio: 'pipe',
    }),
  )
  const item = items[0]
  if (item.metadata['bundle-identifier'] !== metadata.bundleId) throw Error()
  if (String(item.metadata['bundle-version']) !== String(metadata.buildNumber)) throw Error()
  const asset = item.assets.find((entry) => entry.kind === 'software-package')
  const remote = createHash('sha256')
  for await (const chunk of (await get(asset.url)).body) remote.update(chunk)
  if (remote.digest('hex') !== checksum) throw Error()
  return action.href
}

async function install() {
  if (process.env.CI || process.platform !== 'darwin') throw Error()
  const config = JSON.parse(readFileSync(join(directory, 'phone.json'), 'utf8'))
  const { origin } = new URL(config.origin)
  if (origin !== config.origin || !origin.startsWith('https://')) throw Error()
  const token = readFileSync(config.tokenFile, 'utf8').trim()
  if (!token) throw Error()
  const rnd = execFileSync('which', ['rnd'], { encoding: 'utf8' }).trim()
  const qr = createRequire(realpathSync(rnd))('qrcode-terminal')

  async function request(path, method = 'GET', body) {
    const response = await fetch(origin + path, {
      method,
      body,
      headers: {
        authorization: 'Bearer ' + token,
        ...(typeof body === 'string' ? { 'content-type': 'application/json' } : {}),
      },
      redirect: 'error',
      signal: AbortSignal.timeout(180_000),
    })
    if (!response.ok) {
      console.error('Install service returned HTTP', response.status)
      throw Error()
    }
    return response
  }

  const input = readFileSync(0, 'utf8')
  if (process.argv[2] === '--check') {
    const { devices } = await (await request('/api/devices')).json()
    if (!devices.some((device) => device.udid === input)) throw Error()
    return
  }

  const metadata = JSON.parse(input)
  if (!Number.isSafeInteger(metadata.runId)) throw Error()
  const suffix = process.argv[3] === '--reissue' ? '-retry-' + Date.now() : ''
  const output = join(directory, 'install-' + metadata.runId + suffix + '.txt')
  if (existsSync(output)) {
    console.error('This run was already published. Check', output)
    throw Error()
  }
  // The public Actions dispatch ID must never double as a bearer link.
  const id = randomUUID()
  const api = '/api/uploads/builds/' + id
  const ipa = await open(process.argv[2], 'r')
  const digest = createHash('sha256')
  const parts = []
  let size = 0
  try {
    const create = await request(api + '/app.ipa?mpu=create', 'POST')
    const { uploadId } = await create.json()
    if (!uploadId) throw Error()
    const upload = '&uploadId=' + encodeURIComponent(uploadId)
    // Equal 50 MiB parts except for the last, as required by the R2 upload.
    const buffer = Buffer.alloc(50 * 1024 * 1024)
    while (true) {
      const { bytesRead } = await ipa.read(buffer)
      if (!bytesRead) break
      const chunk = buffer.subarray(0, bytesRead)
      size += bytesRead
      digest.update(chunk)
      const part = await request(
        api + '/app.ipa?mpu=part' + upload + '&partNumber=' + (parts.length + 1),
        'PUT',
        chunk,
      )
      parts.push(await part.json())
    }
    await request(api + '/app.ipa?mpu=complete' + upload, 'POST', JSON.stringify({ parts }))
  } finally {
    await ipa.close()
  }

  // The install page becomes available only when metadata is written last.
  // Never send the device list in installer metadata.
  await request(
    api + '/meta.json',
    'PUT',
    JSON.stringify({
      ...metadata,
      // The install service maps version to the manifest's bundle-version.
      // Keep the marketing version separately and send CFBundleVersion here.
      marketingVersion: metadata.version,
      version: String(metadata.buildNumber),
      platform: 'ios',
      size,
      createdAt: new Date().toISOString(),
      provisionedDevices: null,
    }),
  )
  const page = origin + '/install/' + id
  const code = await new Promise((resolve) => qr.generate(page, { small: true }, resolve))
  writeFileSync(output, page + '\n\n' + code + '\n', { mode: 0o600, flag: 'wx' })
  const image = output.replace(/\.txt$/, '.png')
  writeFileSync(
    image,
    await QRCode.toBuffer(page, { margin: 4, width: 600, errorCorrectionLevel: 'M' }),
    { mode: 0o600, flag: 'wx' },
  )
  console.log('Private install link and QR saved to', output, image)
  const checksum = digest.digest('hex')
  const action = await verifyInstall(page, metadata, checksum)
  const direct = output.replace(/\.txt$/, '-direct.png')
  writeFileSync(direct, await QRCode.toBuffer(action, { margin: 4, width: 720 }), {
    mode: 0o600,
    flag: 'wx',
  })
  console.log('Direct install QR saved to', direct)
  console.log('Verified the iPhone install page, manifest and downloaded IPA SHA-256', checksum)
  if (process.stdout.isTTY) console.log(code)
}

install().catch(() => {
  console.error('Could not verify install access or complete private publication.')
  process.exitCode = 1
})
