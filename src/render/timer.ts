// Three 0.187's built-in total adds pass durations. On a tile GPU, vertices
// for the final pass can start while fragments from the scene are still
// running. Use the extent of the sampled intervals, including gaps, once.
export function spanMs(times: BigUint64Array): number | undefined {
  if (times.length < 2 || times.length % 2 !== 0) return
  let first = times[0]
  let last = times[1]
  for (let i = 0; i < times.length; i += 2) {
    const start = times[i],
      finish = times[i + 1]
    if (!start || finish < start) return
    if (start < first) first = start
    if (finish > last) last = finish
  }
  if (last > first) return Number(last - first) / 1e6
}

type Pass = { timestampWrites?: GPURenderPassTimestampWrites }
type Backend = { initTimestampQuery(kind: string, id: unknown, pass: Pass): void }
export const stages = ['Shadows', 'Tracks', 'Mirror', 'Air', 'Scene', 'Output'] as const
const limit = stages.length + 2
const size = limit * 2 * 8

// The only Three-specific hook. Install on this renderer for a sampled
// draw only. The WebGPU descriptor and the readback are owned by the game.
export class RenderTimer {
  private readonly queries: GPUQuerySet
  private readonly resolve: GPUBuffer
  private readonly result: GPUBuffer
  private readonly writes: GPURenderPassTimestampWrites[]
  private readonly fallback: Backend['initTimestampQuery']
  private count = 0
  private next = 0
  private readonly tags = new Uint8Array(limit)
  readonly durations = new Float32Array(stages.length)
  private disposed = false

  static create(device: GPUDevice, candidate: unknown) {
    const backend = candidate as Backend
    if (!device.features.has('timestamp-query') || typeof backend?.initTimestampQuery !== 'function')
      return
    return new RenderTimer(device, backend)
  }

  private constructor(
    private device: GPUDevice,
    private backend: Backend,
  ) {
    this.fallback = backend.initTimestampQuery
    this.queries = device.createQuerySet({ type: 'timestamp', count: 2 * limit })
    this.resolve = device.createBuffer({
      size,
      usage: GPUBufferUsage.QUERY_RESOLVE | GPUBufferUsage.COPY_SRC,
    })
    this.result = device.createBuffer({
      label: 'unbounded-render-times',
      size,
      usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST,
    })
    this.writes = Array.from({ length: limit }, (_, i) => ({
      querySet: this.queries,
      beginningOfPassWriteIndex: i * 2,
      endOfPassWriteIndex: i * 2 + 1,
    }))
  }
  private attach: Backend['initTimestampQuery'] = (kind, _id, descriptor) => {
    if (kind !== 'render') return
    this.tags[this.count] = this.next
    descriptor.timestampWrites = this.writes[this.count++]
    // Three can emit a separate output transform after drawing to the canvas.
    this.next = stages.length - 1
  }
  stage(name: (typeof stages)[number]) {
    this.next = stages.indexOf(name)
  }
  begin() {
    this.count = 0
    this.next = 0
    this.durations.fill(-1)
    this.backend.initTimestampQuery = this.attach
  }
  end() {
    this.backend.initTimestampQuery = this.fallback
  }
  async read() {
    if (!this.count || this.count > limit || this.disposed) return
    const bytes = 16 * this.count
    const encoder = this.device.createCommandEncoder()
    encoder.resolveQuerySet(this.queries, 0, this.count * 2, this.resolve, 0)
    encoder.copyBufferToBuffer(this.resolve, 0, this.result, 0, bytes)
    this.device.queue.submit([encoder.finish()])
    await this.result.mapAsync(GPUMapMode.READ, 0, bytes)
    if (this.disposed) return
    try {
      const times = new BigUint64Array(this.result.getMappedRange(0, bytes))
      const total = spanMs(times)
      if (total !== undefined) {
        for (let i = 0; i < this.count; i++) {
          this.durations[this.tags[i]] = Number(times[2 * i + 1] - times[2 * i]) / 1e6
        }
      }
      return total
    } finally {
      this.result.unmap()
    }
  }
  dispose() {
    this.disposed = true
    this.end()
    this.result.destroy()
    this.resolve.destroy()
    this.queries.destroy()
  }
}
