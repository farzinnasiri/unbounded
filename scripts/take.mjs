import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { unlink, writeFile } from 'node:fs/promises'
import path from 'node:path'
import assert from 'node:assert/strict'

// Hands-only rehearsal. The field, camera, contact and wing use the ordinary
// game code. Each output frame spans four fixed ticks. This is for visual
// comparison, not a way to measure frame rate.
const fps = 30
function gesture(family, take, frame) {
  const t = frame / fps
  const salt = family === 'salt'
  if (take === 'walk')
    return {
      drive: t < 1 || t > 5 ? 0 : 0.29,
      steer: t > 3 && t < 4 ? 0.33 : 0,
      brake: t > 5,
      tune: salt ? 0.38 : 0.79,
    }
  const arc = (start, end) =>
    t < start || t > end ? 0 : Math.sin((Math.PI * (t - start)) / (end - start)) ** 2
  if (salt)
    return {
      steer: -0.59 * arc(7.5, 10.8) + 0.93 * arc(10, 12.2) - 0.76 * arc(12.3, 15.7),
      tune: 0.49 + 0.31 * arc(7.5, 13.4),
      drive: t < 8.5 ? 1 : t < 11 ? 0.18 : t < 15.9 ? 0.96 : 0,
      brake: t > 16.5,
    }
  return {
    steer: -0.25 * arc(2.2, 6.1) + 0.64 * arc(7.4, 11.3) - 0.57 * arc(12, 16.3),
    tune: 0.83 - 0.27 * arc(2.3, 6.7) + 0.13 * arc(6.7, 11.4),
    drive: t < 5.9 ? 1 : t < 7.45 ? -0.58 : t < 10.5 ? 0.012 : t < 13.2 ? 0.99 : t < 14.9 ? -0.46 : 0,
    brake: t > 15.9 && t < 17.15,
  }
}
function encoder(file, soundtrack) {
  const process = spawn(
    'ffmpeg',
    [
      '-v',
      'error',
      '-y',
      '-threads',
      '2',
      '-f',
      'image2pipe',
      '-framerate',
      String(fps),
      '-c:v',
      'mjpeg',
      '-i',
      'pipe:0',
      '-f',
      's16le',
      '-ar',
      '48000',
      '-ac',
      '2',
      '-i',
      soundtrack,
      '-vf',
      'pad=ceil(iw/2)*2:ceil(ih/2)*2',
      '-c:a',
      'aac',
      '-b:a',
      '160k',
      '-vcodec',
      'libx264',
      '-preset',
      'fast',
      '-crf',
      '22',
      '-threads',
      '2',
      '-movflags',
      '+faststart',
      '-pix_fmt',
      'yuv420p',
      file,
    ],
    { stdio: ['pipe', 'ignore', 'inherit'] },
  )
  return process
}
export async function takeFilm({ page, api, family, output, json }) {
  const take = process.env.QA_TAKE ?? 'ride'
  assert.ok(['walk', 'ride'].includes(take))
  const stills = process.env.QA_STILLS?.split(',').map(Number)
  const shots = new Set(
    stills ?? (take === 'ride' ? [0, 94, 152, 211, 256, 378, 498] : [0, 50, 62, 81, 104, 121, 186]),
  )
  const count = stills ? Math.max(...shots) + 1 : fps * (take === 'ride' ? 18 : 7)
  const file = family + '-' + take
  const route = [],
    samples = []
  await api('options', { quality: 'ultra', resolution: 1, adaptive: false })
  await api('reset')
  const initial = await api('state')
  for (let i = 1; i < count; i++) {
    const input = gesture(family, take, i)
    const last = route[route.length - 1]
    if (last && ['drive', 'tune', 'steer', 'brake'].every((k) => last.input[k] === input[k]))
      last.ticks += 4
    else route.push({ ticks: 4, input })
  }
  const soundtrack = path.join(output, file + '.s16le')
  if (!stills) {
    const { pcm, ...audio } = await api('soundtrack', [
      ...route,
      { ticks: 4, input: gesture(family, take, count) },
    ])
    await json(file + '-mix', audio)
    assert.equal(audio.rate, 48000)
    assert.ok(audio.peak > 0.01 && audio.peak < 0.96, 'Silent or clipped output')
    await writeFile(soundtrack, Buffer.from(pcm, 'base64'))
  }
  const video = stills ? null : encoder(path.join(output, file + '.mp4'), soundtrack)
  const closed = video ? once(video, 'close') : null
  let failure
  video?.stdin.on('error', (e) => {
    failure = e
  })
  video?.on('error', (e) => {
    failure = e
  })
  try {
    let ticks = 0,
      step
    for (let i = 0; i < count; i++) {
      if (failure) throw failure
      const input = gesture(family, take, i)
      if (i) {
        // Batch identical inputs between requested stills.
        if (step && ['drive', 'tune', 'steer', 'brake'].some((k) => step[k] !== input[k])) {
          await api('advance', ticks, step)
          ticks = 0
        }
        step = input
        ticks += 4
      }
      const shot = shots.has(i)
      if (!video && !shot) continue
      const frame = await page.evaluate(
        ([n, input, shot, video]) => {
          const state = globalThis.__unbounded.advance(n, input)
          const surface = document.querySelector('canvas')
          return {
            png: shot ? surface.toDataURL('image/png').split(',')[1] : null,
            jpg: video ? surface.toDataURL('image/jpeg', 0.965).split(',')[1] : null,
            state,
          }
        },
        [ticks, step ?? {}, shot, !!video],
      )
      ticks = 0
      step = undefined
      assert.equal(frame.state.tick, i * 4)
      assert.equal(frame.state.recoveries, 0)
      if (i % 15 === 0 || shot || i === count - 1) samples.push(frame.state)
      if (shot)
        await writeFile(
          path.join(output, file + '-' + String(i).padStart(3, '0') + '.png'),
          Buffer.from(frame.png, 'base64'),
        )
      if (video && !video.stdin.write(Buffer.from(frame.jpg, 'base64'))) await once(video.stdin, 'drain')
    }
  } finally {
    if (video) {
      video.stdin.end()
      const [code] = await closed
      await unlink(soundtrack)
      assert.equal(code, 0, 'ffmpeg failed')
    }
  }
  const last = samples.at(-1)
  console.log(
    file,
    count,
    'frames',
    Math.round(last.distance),
    'm',
    Math.round(Math.max(...samples.map((s) => s.agl))),
    'm peak clearance',
  )
  await json(file + '-inputs', { fps, initial, route, samples })
}
