import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { writeFile } from 'node:fs/promises'
import path from 'node:path'
import assert from 'node:assert/strict'

// Hands-only rehearsal. The field, camera, contact and wing use the ordinary
// game code. Each output frame spans four fixed ticks. This is for visual
// comparison, not a way to measure frame rate.
const fps = 30
function gesture(family, take, frame) {
  const t = frame / fps
  const salt = family === 'salt'
  const steer =
    (salt ? 0.72 : 0.42) *
    Math.sin((t - 1.6) * 0.55 + (salt ? 4.7 : 3.14)) *
    Math.min(1, Math.max(0, t - 1.6))
  if (take === 'walk')
    return {
      drive: t < 1 || t > 5 ? 0 : 0.29,
      steer: t > 3 && t < 4 ? 0.33 : 0,
      brake: t > 5,
      tune: salt ? 0.38 : 0.79,
    }
  return {
    steer,
    tune: salt ? 0.59 + 0.18 * Math.cos(t * 0.98) : 0.84 + 0.13 * Math.cos(t * 0.73),
    drive: salt
      ? t < 14
        ? 1
        : t < 16
          ? 0
          : 0.6
      : t < 3.25
        ? 1
        : t < 6
          ? 0
          : t < 8.5
            ? 0.71
            : t < 11
              ? -0.48
              : 0.02,
  }
}
function encoder(file) {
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
      '-vf',
      'pad=ceil(iw/2)*2:ceil(ih/2)*2',
      '-an',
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
  const video = stills ? null : encoder(path.join(output, file + '.mp4'))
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
        const last = route[route.length - 1]
        if (last && ['drive', 'tune', 'steer', 'brake'].every((k) => last.input[k] === input[k]))
          last.ticks += 4
        else route.push({ ticks: 4, input })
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
