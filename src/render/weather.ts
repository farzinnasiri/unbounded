import {
  LinearSRGBColorSpace,
  CustomBlending,
  Mesh,
  MeshBasicNodeMaterial,
  OneFactor,
  OneMinusSrcAlphaFactor,
  PlaneGeometry,
  RenderTarget,
  type PerspectiveCamera,
  type WebGPURenderer,
} from 'three/webgpu'
import { positionGeometry, screenUV, texture, vec4 } from 'three/tsl'
import type { Terrain } from './terrain'

// Air is a soft, layered wash. Shading every overlapping veil at screen
// resolution is costly on a portrait display. Share the exact terrain
// positions, render depth + air once at lower resolution, then composite
// the premultiplied plate behind the full-resolution ink and particles.
export class Weather {
  readonly plate = new RenderTarget(1, 1, { depthBuffer: true, colorSpace: LinearSRGBColorSpace })
  readonly mesh: Mesh<PlaneGeometry, MeshBasicNodeMaterial>
  private depth = new MeshBasicNodeMaterial({ colorWrite: false })
  private alpha = 1
  constructor(
    private readonly terrain: Terrain,
    private readonly pigment: MeshBasicNodeMaterial,
  ) {
    for (const obj of terrain.root.children) obj.layers.enable(1)
    this.depth.positionNode = pigment.positionNode
    const m = new MeshBasicNodeMaterial({
      depthTest: false,
      depthWrite: false,
      transparent: true,
      blending: CustomBlending,
      blendSrc: OneFactor,
      blendDst: OneMinusSrcAlphaFactor,
    })
    m.vertexNode = vec4(positionGeometry.xy, 0, 1)
    m.colorNode = texture(this.plate.texture, screenUV)
    this.mesh = new Mesh(new PlaneGeometry(2, 2), m)
    this.mesh.frustumCulled = false
    this.mesh.renderOrder = 1
  }
  begin(r: WebGPURenderer, c: PerspectiveCamera) {
    this.alpha = r.getClearAlpha()
    r.setClearAlpha(0)
    this.terrain.setMaterial(this.depth)
    c.layers.set(1)
    r.setRenderTarget(this.plate)
  }
  end(r: WebGPURenderer, c: PerspectiveCamera) {
    r.setRenderTarget(null)
    c.layers.set(0)
    this.terrain.setMaterial(this.pigment)
    r.setClearAlpha(this.alpha)
  }
  dispose() {
    this.mesh.geometry.dispose()
    this.mesh.material.dispose()
    this.depth.dispose()
    this.plate.dispose()
  }
}
