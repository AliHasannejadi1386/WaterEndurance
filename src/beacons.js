import * as T from 'three'
import { R } from './run.js'
import { contact } from './water.js'

// Instanced Red Maritime Sea Beacons:
// All beacon structural geometry is merged into 1 single InstancedMesh (1 draw call total!)
// + 1 InstancedMesh for all glowing top lanterns (1 draw call total!) -> ~100x fewer draw calls!

function mergeColoredGeos(parts) {
  let totalVerts = 0
  const expanded = parts.map(([geo, r, g, b]) => {
    const ng = geo.index ? geo.toNonIndexed() : geo
    totalVerts += ng.attributes.position.count
    return [ng, r, g, b]
  })
  const pos = new Float32Array(totalVerts * 3)
  const norm = new Float32Array(totalVerts * 3)
  const col = new Float32Array(totalVerts * 3)
  let off = 0
  for (const [ng, r, g, b] of expanded) {
    const p = ng.attributes.position.array
    const n = ng.attributes.normal.array
    const count = ng.attributes.position.count
    pos.set(p, off * 3)
    norm.set(n, off * 3)
    for (let i = 0; i < count; i++) {
      const k = (off + i) * 3
      col[k] = r; col[k + 1] = g; col[k + 2] = b
    }
    off += count
    ng.dispose()
  }
  const merged = new T.BufferGeometry()
  merged.setAttribute('position', new T.BufferAttribute(pos, 3))
  merged.setAttribute('normal', new T.BufferAttribute(norm, 3))
  merged.setAttribute('color', new T.BufferAttribute(col, 3))
  return merged
}

function buildMergedBeaconBodyGeo() {
  const parts = []
  const addCyl = (rt, rb, h, segs, x, y, z, r, g, b) => {
    const geo = new T.CylinderGeometry(rt, rb, h, segs)
    geo.rotateX(Math.PI / 2)
    geo.translate(x, y, z)
    parts.push([geo, r, g, b])
  }
  addCyl(1.38, 1.48, 0.85, 16, 0, 0, -0.18, 0.28, 0.06, 0.06) // dark submerged anti-fouling skirt
  addCyl(1.42, 1.50, 0.56, 16, 0, 0, 0.48, 0.86, 0.11, 0.08)  // red floating pontoon deck
  addCyl(1.45, 1.45, 0.14, 16, 0, 0, 0.58, 0.94, 0.96, 0.98)  // white safety rim band
  addCyl(0.46, 0.92, 2.35, 12, 0, 0, 1.85, 0.88, 0.12, 0.09)  // red central tower
  for (let i = 0; i < 4; i++) {
    const a = i * Math.PI * 0.5 + Math.PI * 0.25
    addCyl(0.06, 0.075, 2.35, 6, Math.cos(a) * 0.82, Math.sin(a) * 0.82, 1.75, 0.72, 0.10, 0.08)
  }
  addCyl(0.68, 0.62, 0.22, 12, 0, 0, 3.06, 0.92, 0.94, 0.96)  // upper service collar
  addCyl(0.32, 0.42, 0.42, 10, 0, 0, 3.36, 0.16, 0.19, 0.23)  // dark lantern pedestal
  const roof = new T.ConeGeometry(0.36, 0.22, 10)
  roof.rotateX(Math.PI / 2)
  roof.translate(0, 0, 4.14)
  parts.push([roof, 0.20, 0.22, 0.26])
  return mergeColoredGeos(parts)
}

function buildLanternGeo() {
  const geo = new T.SphereGeometry(0.34, 10, 8)
  geo.translate(0, 0, 3.74)
  const count = geo.attributes.position.count
  const col = new Float32Array(count * 3)
  for (let i = 0; i < count; i++) {
    col[3 * i] = 1.0; col[3 * i + 1] = 0.24; col[3 * i + 2] = 0.08
  }
  geo.setAttribute('color', new T.BufferAttribute(col, 3))
  return geo
}

function makeGlowSpriteTexture() {
  const size = 96
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = size
  const ctx = canvas.getContext('2d')
  const grad = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2)
  grad.addColorStop(0.0, 'rgba(255, 245, 220, 1.0)')
  grad.addColorStop(0.18, 'rgba(255, 110, 62, 0.92)')
  grad.addColorStop(0.48, 'rgba(255, 34, 18, 0.40)')
  grad.addColorStop(1.0, 'rgba(180, 0, 0, 0.0)')
  ctx.fillStyle = grad
  ctx.fillRect(0, 0, size, size)
  const tex = new T.CanvasTexture(canvas)
  tex.needsUpdate = true
  return tex
}

const beaconRingVert = /*glsl*/`
  attribute vec4 bStage;
  varying vec2 st;
  varying float facing;
  varying float phase;
  void main(){
    st=position.xy;
    phase=bStage.y;
    vec3 n=normalize((instanceMatrix*vec4(st,0.,1.)).xyz);
    facing=smoothstep(.04,.30,n.z)*bStage.x;
    gl_Position=vec4(n.xy,0.,1.);
  }`

const beaconRingFrag = /*glsl*/`
  uniform float t;
  varying vec2 st;
  varying float facing;
  varying float phase;
  void main(){
    float r=length(st);
    float ripple=sin(5.5*r-3.4*t+phase)*exp(-max(0.,r-1.05)*1.15);
    float ring=smoothstep(.65,1.18,r)*(1.-smoothstep(1.3,2.5,r));
    float elev=max(0.,ripple*.36)*ring;
    float lap=exp(-pow((r-1.15)*4.5,2.))*.14;
    float shadow=(1.-smoothstep(.88,1.55,r))*.68;
    gl_FragColor=vec4(elev,lap,lap*.35,shadow)*facing;
  }`

const MAX_BEACONS = 14
const bn = new T.Vector3(), be = new T.Vector3(), bf = new T.Vector3()
const bm = new T.Matrix4(), bTilt = new T.Matrix4(), bScale = new T.Vector3()
const bpos = new T.Vector3(), blamp = new T.Vector3(), bCol = new T.Color()

export class Beacons {
  constructor(scene, waterPass, uniforms) {
    this.glowTex = makeGlowSpriteTexture()
    const bodyGeo = buildMergedBeaconBodyGeo()
    const bodyMat = new T.MeshStandardMaterial({
      color: 0xffffff,
      vertexColors: true,
      roughness: 0.36,
      metalness: 0.28,
      envMapIntensity: 1.12,
    })
    this.bodyInst = new T.InstancedMesh(bodyGeo, bodyMat, MAX_BEACONS)
    this.bodyInst.instanceMatrix.setUsage(T.DynamicDrawUsage)
    this.bodyInst.frustumCulled = false
    scene.add(this.bodyInst)

    const lampGeo = buildLanternGeo()
    const lampMat = new T.MeshBasicMaterial({ color: 0xffffff })
    this.lampInst = new T.InstancedMesh(lampGeo, lampMat, MAX_BEACONS)
    this.lampInst.instanceMatrix.setUsage(T.DynamicDrawUsage)
    this.lampInst.frustumCulled = false
    scene.add(this.lampInst)

    // Register ONLY the 2 instanced meshes for mirror reflections (2 draw calls instead of 108!)
    this.reflectorMeshes = [this.bodyInst, this.lampInst]

    // Lightweight additive beacon lantern glow sprites (only visible when beacon is on front hemisphere)
    this.halos = []
    for (let i = 0; i < MAX_BEACONS; i++) {
      const sp = new T.Sprite(new T.SpriteMaterial({
        map: this.glowTex,
        color: 0xff4020,
        transparent: true,
        blending: T.AdditiveBlending,
        depthWrite: false,
      }))
      sp.visible = false
      scene.add(sp)
      this.halos.push(sp)
    }

    this.lightPool = Array.from({ length: MAX_BEACONS }, () => ({
      x: 0, y: 0, z: 0, radius: 7.4, r: 1, g: 0.14, b: 0.03, intensity: 0, priority: 0,
    }))
    this.activeLightCount = 0

    const plane = new T.PlaneGeometry(5.4, 5.4, 6, 6)
    this.stage = new T.InstancedBufferAttribute(new Float32Array(MAX_BEACONS * 4), 4).setUsage(T.DynamicDrawUsage)
    plane.setAttribute('bStage', this.stage)
    this.ringMesh = new T.InstancedMesh(
      plane,
      new T.ShaderMaterial({
        uniforms,
        vertexShader: beaconRingVert,
        fragmentShader: beaconRingFrag,
        ...contact,
      }),
      MAX_BEACONS
    )
    this.ringMesh.instanceMatrix.setUsage(T.DynamicDrawUsage)
    this.ringMesh.frustumCulled = false
    waterPass.add(this.ringMesh)
  }

  update(game, toView, t, sampleHeight) {
    const list = game.beacons || []
    let instCount = 0
    let ringCount = 0
    this.activeLightCount = 0

    for (let i = 0; i < this.halos.length; i++) this.halos[i].visible = false

    for (let i = 0; i < list.length && instCount < MAX_BEACONS; i++) {
      const item = list[i]
      bn.copy(item.n).applyMatrix3(toView)
      if (bn.z < -0.25) continue

      if (Math.abs(item.n.y) < 0.96) be.set(0, 1, 0)
      else be.set(1, 0, 0)
      be.cross(item.n).normalize().applyAxisAngle(item.n, item.id * 1.9).applyMatrix3(toView)
      bf.crossVectors(bn, be)

      const waveH = sampleHeight ? sampleHeight(item.n) : 0
      const bob = waveH * 0.72 + Math.sin(t * 2.1 + item.phase) * 0.08
      const tiltX = Math.sin(t * 1.65 + item.phase) * 0.06
      const tiltY = Math.cos(t * 1.35 + item.phase * 1.3) * 0.05
      const s = item.scale || 1.0

      bm.makeBasis(be, bf, bn)
      bTilt.makeRotationX(tiltX)
      bm.multiply(bTilt)
      bTilt.makeRotationY(tiltY)
      bm.multiply(bTilt)
      bm.scale(bScale.set(s, s, s))
      bm.setPosition(bpos.copy(bn).multiplyScalar(R + bob))

      const cyc = Math.sin(t * 2.6 + item.phase)
      const pulse = 0.62 + 0.58 * Math.pow(0.5 + 0.5 * cyc, 2.2)
      const limbFade = T.MathUtils.smoothstep(bn.z, 0.04, 0.24)

      this.bodyInst.setMatrixAt(instCount, bm)
      this.lampInst.setMatrixAt(instCount, bm)
      bCol.setRGB(1.0 * pulse + 0.35, 0.24 * pulse + 0.06, 0.07 * pulse)
      this.lampInst.setColorAt(instCount, bCol)

      blamp.copy(bn).multiplyScalar(R + bob + 3.78 * s)
      if (limbFade > 0.01) {
        const halo = this.halos[instCount]
        halo.visible = true
        halo.position.copy(blamp)
        halo.material.opacity = (0.58 + 0.42 * pulse) * limbFade
        const hs = (3.0 + 2.0 * pulse) * s
        halo.scale.set(hs, hs, 1)
      }
      instCount++

      if (bn.z > -0.05 && ringCount < MAX_BEACONS) {
        bm.makeBasis(be, bf, bn).scale(bScale.set(s * 1.15, s * 1.15, 1))
        bm.setPosition(bpos.copy(bn).multiplyScalar(R))
        this.stage.setXYZW(ringCount, 1.0, item.phase, s, 0)
        this.ringMesh.setMatrixAt(ringCount++, bm)
      }

      if (bn.z > 0.08) {
        const lp = this.lightPool[this.activeLightCount++]
        lp.x = blamp.x; lp.y = blamp.y; lp.z = blamp.z
        lp.radius = 7.4 * s
        lp.r = 1.0; lp.g = 0.14; lp.b = 0.03
        lp.intensity = 3.55 * pulse * limbFade
        lp.priority = bn.z
      }
    }

    this.bodyInst.count = instCount
    this.lampInst.count = instCount
    if (instCount > 0) {
      this.bodyInst.instanceMatrix.needsUpdate = true
      this.lampInst.instanceMatrix.needsUpdate = true
      if (this.lampInst.instanceColor) this.lampInst.instanceColor.needsUpdate = true
    }
    this.ringMesh.count = ringCount
    if (ringCount > 0) {
      this.ringMesh.instanceMatrix.needsUpdate = true
      this.stage.needsUpdate = true
    }
  }
}
