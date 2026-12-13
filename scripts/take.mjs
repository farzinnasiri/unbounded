import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { unlink, writeFile } from 'node:fs/promises'
import path from 'node:path'
import assert from 'node:assert/strict'

// Hands-only rehearsal. The field, camera, contact and wing use the ordinary
// game code. Each output frame spans four fixed ticks. This is for visual
// comparison, not a way to measure frame rate.
const fps = 30
function gesture(family, take, frame, code, initialTune) {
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
  if (take === 'voyage') {
    if (code === 6534) return { tune: initialTune, jump: true }
    if (code === 734 || code === 480 || code === 421)
      return { drive: 1, tune: initialTune, steer: 0.55 * arc(12.55, 14.4) - 0.68 * arc(14.55, 17.1) }
    if (code === 5) {
      if (t < 3.4) return { drive: 1, tune: 0.5 }
      if (t < 6) return { drive: 1, tune: 0.16, steer: 0.49 }
      if (t < 9.3) return { drive: 0.84, tune: 0.73, jump: true }
      if (t < 10.25) return { drive: 0.32, tune: 0.52 }
      if (t < 11.1) return { drive: 0.84, tune: 0.5 }
      return { drive: 0.93, tune: 0.42 + 0.18 * arc(14, 18), steer: -0.76 * arc(11.25, 15.2) }
    }
    if (!salt)
      return {
        drive: t < 6 ? 1 : t < 7.24 ? -1 : t < 11 ? 0.03 : t < 14.2 ? 0.98 : -0.46,
        jump: t < 1.38,
        steer: 0.59 * arc(8.42, 11.44) - 0.78 * arc(11.95, 15.55),
        tune: initialTune,
      }
    if (code === 40 || code === 47)
      return {
        drive: 1,
        steer: -0.69 * arc(2.4, 4) + 0.74 * arc(5, 7.3) - 0.68 * arc(8, 10.4),
        tune: 0.68,
        jump: t > 10.9 && t < 11.32,
        brake: t > 15.44,
      }
  }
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
export async function takeFilm({ page, api, family, output, json, report, code }) {
  const take = report ? 'replay' : (process.env.QA_TAKE ?? 'ride')
  assert.ok(report || ['walk', 'ride', 'voyage'].includes(take))
  const stills = process.env.QA_STILLS?.split(',').map(Number)
  const shots = new Set(
    stills ??
      (report
        ? [0, Math.ceil(report.replay.ticks / 4)]
        : take === 'voyage'
          ? [0, 83, 166, 210, 270, 321, 353, 412, 489]
          : take === 'ride'
            ? [0, 94, 152, 211, 256, 378, 498]
            : [0, 50, 62, 81, 104, 121, 186]),
  )
  const total = report ? 1 + Math.ceil(report.replay.ticks / 4) : fps * (take === 'walk' ? 7 : 18)
  for (const shot of shots)
    assert.ok(Number.isInteger(shot) && shot >= 0 && shot < total, 'Frame out of bounds')
  const count = stills ? Math.max(...shots) + 1 : total
  const file = (code ?? family) + '-' + take
  const route = [],
    samples = []
  if (report) {
    await api('replayReport', report, 0)
    // The phone stores already-normalized controls. Boundaries can fall
    // inside one video frame, including a one-tick brake or change of edge.
    for (const [ticks, steer, drive, tune, mask] of report.replay.runs)
      route.push({
        ticks,
        input: { steer, drive, tune, brake: !!(mask & 1), jump: !!(mask & 2), burst: !!(mask & 4) },
      })
  } else {
    await api('options', { quality: 'ultra', resolution: 1, adaptive: false })
    await api('reset')
    const { pose } = await api('state')
    for (let i = 1; i <= count; i++) {
      const input = gesture(family, take, i, code, pose.tune)
      const last = route[route.length - 1]
      if (
        last &&
        ['drive', 'tune', 'steer', 'brake', 'jump', 'burst'].every((k) => last.input[k] === input[k])
      )
        last.ticks += 4
      else route.push({ ticks: 4, input })
    }
  }
  const initial = await api('state')
  const soundtrack = path.join(output, file + '.s16le')
  if (!stills) {
    const { pcm, ...audio } = await api('soundtrack', route, report)
    await json(file + '-mix', audio)
    assert.equal(audio.rate, 48000)
    assert.ok(audio.peak < 0.96 && (report || audio.peak > 0.01), 'Silent or clipped output')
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
    let at = 0,
      cursor = 0,
      offset = 0
    for (let i = 0; i < count; i++) {
      if (failure) throw failure
      const shot = shots.has(i)
      if (!video && !shot) continue
      const target = Math.min(i * 4, report?.replay.ticks ?? Infinity)
      const batch = []
      while (at < target) {
        const { ticks, input } = route[cursor]
        const n = Math.min(target - at, ticks - offset)
        batch.push({ ticks: n, input })
        at += n
        offset += n
        if (offset === ticks) {
          cursor++
          offset = 0
        }
      }
      const frame = await page.evaluate(
        ([batch, shot, video]) => {
          const game = globalThis.__unbounded
          let state
          for (const entry of batch) state = game.advance(entry.ticks, entry.input)
          if (!state) state = game.advance(0)
          const surface = document.querySelector('canvas')
          return {
            png: shot ? surface.toDataURL('image/png').split(',')[1] : null,
            jpg: video ? surface.toDataURL('image/jpeg', 0.965).split(',')[1] : null,
            state,
          }
        },
        [batch, shot, !!video],
      )
      assert.equal(frame.state.tick, initial.tick + target)
      if (!report) assert.equal(frame.state.recoveries, 0)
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
  return last
}
