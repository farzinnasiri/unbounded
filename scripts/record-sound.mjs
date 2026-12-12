import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { writeFile } from 'node:fs/promises'
import path from 'node:path'
import assert from 'node:assert/strict'

// Playwright's recorder captures the page image, without audio. Only
// during a recording, tap the Web Audio output into a MediaRecorder.
// No microphone input, permission prompt, app code change or dev API.
export async function recordSound(page, output) {
  await page.addInitScript(() => {
    const connect = AudioNode.prototype.connect
    let sink,
      recording,
      armed = false,
      start = 0
    const chunks = []
    function begin() {
      if (!armed || !sink || recording) return
      armed = false
      recording = new MediaRecorder(sink.stream, {
        mimeType: 'audio/webm;codecs=opus',
        audioBitsPerSecond: 192000,
      })
      chunks.length = 0
      recording.ondataavailable = (event) => chunks.push(event.data)
      start = Date.now()
      recording.start()
    }
    AudioNode.prototype.connect = function (destination, ...args) {
      const result = connect.call(this, destination, ...args)
      if (!sink && destination === this.context.destination && this.context instanceof AudioContext) {
        sink = this.context.createMediaStreamDestination()
        connect.call(this, sink)
        begin()
      }
      return result
    }
    window.captureMix = {
      start() {
        armed = true
        begin()
      },
      stop() {
        if (!recording) throw new Error('No game audio reached the output')
        return new Promise((resolve, reject) => {
          recording.onerror = (event) => reject(new Error(event.error.message))
          recording.onstop = () => {
            const read = new FileReader()
            read.onload = () => resolve({ start, data: read.result.split(',')[1] })
            read.onerror = () => reject(read.error)
            read.readAsDataURL(new Blob(chunks))
            recording = null
          }
          recording.stop()
        })
      },
    }
  })
  // Each world gets a separate take because the audio clock is suspended
  // in the menu. Matching the two clocks is accurate to roughly one frame.
  const epoch = await page.evaluate(() => Date.now())
  const clips = []
  return {
    start: () => page.evaluate(() => window.captureMix.start()),
    async stop(name) {
      const { start, data } = await page.evaluate(() => window.captureMix.stop())
      const audioFile = path.join(output, name + '-audio.webm')
      const delay = Math.max(0, start - epoch)
      const bytes = Buffer.from(data, 'base64')
      assert.ok(bytes.length > 4096, 'Audio capture was empty')
      await writeFile(audioFile, bytes)
      clips.push({ audioFile, delay })
    },
    async merge(video) {
      const mix = clips
        .map(({ delay }, i) => '[' + (i + 1) + ':a]adelay=' + delay + ':all=1[a' + i + ']')
        .join(';')
      const bus =
        clips.map((_, i) => '[a' + i + ']').join('') +
        'amix=inputs=' +
        clips.length +
        ':normalize=0:duration=longest[sound]'
      const encoder = spawn(
        'ffmpeg',
        [
          '-v',
          'error',
          '-y',
          '-threads',
          '2',
          '-i',
          video,
          ...clips.flatMap(({ audioFile }) => ['-i', audioFile]),
          '-filter_complex',
          mix + ';' + bus,
          '-map',
          '0:v',
          '-map',
          '[sound]',
          '-c:a',
          'aac',
          '-b:a',
          '160k',
          '-c:v',
          'libx264',
          '-preset',
          'fast',
          '-crf',
          '20',
          '-threads',
          '2',
          '-pix_fmt',
          'yuv420p',
          '-movflags',
          '+faststart',
          path.join(output, 'touch.mp4'),
        ],
        { stdio: ['ignore', 'ignore', 'inherit'] },
      )
      const [exit] = await once(encoder, 'close')
      assert.equal(exit, 0, 'Recording conversion failed')
      await writeFile(path.join(output, 'touch-audio.json'), JSON.stringify(clips, null, 2))
    },
  }
}
