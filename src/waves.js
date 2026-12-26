import { Vector3 } from 'three'
import { R } from './run.js'

export const PATCH = 38
const tau = 2 * Math.PI
const G = 9.81
const windSpeed = 5.6
const windFetch = windSpeed ** 2 / G
const baseRms = 0.39
const baseChop = 1.02

// 4096-entry trig LUT eliminates 16k+ Math.cos/Math.sin calls per frame in the FFT loop!
const LUT_SIZE = 4096
const LUT_MASK = LUT_SIZE - 1
const LUT_SCALE = LUT_SIZE / tau
const COS_LUT = new Float32Array(LUT_SIZE)
const SIN_LUT = new Float32Array(LUT_SIZE)
for (let i = 0; i < LUT_SIZE; i++) {
  const a = (i * tau) / LUT_SIZE
  COS_LUT[i] = Math.cos(a)
  SIN_LUT[i] = Math.sin(a)
}

function transform(real, imag, n, step, reorder, cos, sin) {
  for (let line = 0; line < n; line++) {
    const start = step === 1 ? line * n : line
    for (let i = 0; i < n; i++) {
      const target = reorder[i]
      if (target <= i) continue
      const a = start + i * step, b = start + target * step
      const x = real[a], y = imag[a]
      real[a] = real[b]; imag[a] = imag[b]
      real[b] = x; imag[b] = y
    }
    for (let half = 1; half < n; half <<= 1) {
      const offset = half * step
      const increment = n / (half << 1)
      const stride = offset << 1
      const endLine = start + n * step
      for (let j = start; j < endLine; j += stride) {
        for (let a = j, k = 0; a < j + offset; a += step, k += increment) {
          const b = a + offset
          const ck = cos[k], sk = sin[k]
          const rb = real[b], ib = imag[b]
          const x = ck * rb - sk * ib
          const y = ck * ib + sk * rb
          real[b] = real[a] - x; imag[b] = imag[a] - y
          real[a] += x; imag[a] += y
        }
      }
    }
  }
}

export class Sea {
  constructor(n = 128) {
    this.n = n
    const count = n * n
    this.height = new Float32Array(count)
    this.potential = new Float32Array(count)
    this.normal = new Uint8ClampedArray(4 * count)
    this.geometry = new Uint8ClampedArray(4 * count)
    this.cos = new Float32Array(n)
    this.sin = new Float32Array(n)
    this.order = new Uint16Array(n)
    this.data = new Float32Array(4 * count)
    this.pairs = new Uint32Array(2 * count)
    this.modes = 0
    this.time = NaN
    this.waveHeight = 1.0
    this.choppiness = 1.0
    this.swellScale = 1.0
    this.windDirection = 32
    this.dirty = true
    for (let i = 0; i < n; i++) {
      let reverse = 0
      for (let j = 1; j < n; j <<= 1) reverse = (reverse << 1) + ((i & j) ? 1 : 0)
      this.order[i] = reverse
      this.cos[i] = Math.cos(tau * i / n)
      this.sin[i] = Math.sin(tau * i / n)
    }
    this.buildSpectrum(this.windDirection)
    this.sampleHeight = point => this.sample(point)
    this.tmp = new Vector3()
    this.update(0)
  }

  buildSpectrum(windDirectionDeg) {
    const n = this.n
    const rad = windDirectionDeg * Math.PI / 180
    const wx = Math.sin(rad), wy = Math.cos(rad)
    let seed = 34102
    function random() {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
      return (seed + 0.5) / 4294967296
    }
    this.modes = 0
    let energy = 0
    const mask = n - 1
    for (let y = -n / 2 + 1; y < n / 2; y++) {
      for (let x = -n / 2 + 1; x < n / 2; x++) {
        const len = Math.hypot(x, y)
        if (!len || len >= n * 0.47) continue
        const k = len * tau / PATCH
        const wind = (wx * x + wy * y) / len
        const spread = (0.16 + 0.84 * wind * wind) * (wind < 0 ? 0.16 : 1.0)
        const power = spread * Math.exp(-1 / (k * windFetch) ** 2 - (k * 0.145) ** 2) / (k ** 4)
        const amp = Math.sqrt(-2 * Math.log(random()) * power)
        const idx = this.modes++
        this.data[4 * idx] = amp
        this.data[4 * idx + 1] = random() * tau
        this.data[4 * idx + 2] = Math.sqrt(G * k)
        this.data[4 * idx + 3] = baseChop / k
        this.pairs[2 * idx] = (y & mask) * n + (x & mask)
        this.pairs[2 * idx + 1] = (-y & mask) * n + (-x & mask)
        energy += amp * amp * 0.5
      }
    }
    const gain = baseRms / (2 * Math.sqrt(energy))
    for (let i = 0; i < this.modes; i++) this.data[4 * i] *= gain
    this.windDirection = windDirectionDeg
    this.dirty = true
  }

  setParams(params) {
    const wh = params.waveHeight ?? this.waveHeight
    const ch = params.choppiness ?? this.choppiness
    const ss = params.swellScale ?? this.swellScale
    const wd = params.windDirection ?? this.windDirection
    if (Math.abs(wd - this.windDirection) > 0.5) {
      this.buildSpectrum(wd)
    }
    if (wh !== this.waveHeight || ch !== this.choppiness || ss !== this.swellScale) {
      this.waveHeight = wh
      this.choppiness = ch
      this.swellScale = ss
      this.dirty = true
    }
  }

  update(time) {
    if (time === this.time && !this.dirty) return false
    this.time = time
    this.dirty = false
    const { n, height: h, potential: p, data, pairs, normal, geometry, modes } = this
    const ampScale = this.waveHeight
    const chopScale = this.choppiness
    h.fill(0); p.fill(0)

    for (let i = 0; i < modes; i++) {
      const i4 = i << 2
      const phase = data[i4 + 1] - data[i4 + 2] * time
      const lutIdx = ((phase * LUT_SCALE) | 0) & LUT_MASK
      const a0 = data[i4] * ampScale
      const x = a0 * COS_LUT[lutIdx]
      const y = a0 * SIN_LUT[lutIdx]
      const i2 = i << 1
      const a = pairs[i2], b = pairs[i2 + 1]
      const q = data[i4 + 3] * chopScale
      const yq = y * q, xq = x * q
      h[a] += x - yq; p[a] += y + xq
      h[b] += x + yq; p[b] += -y + xq
    }

    transform(h, p, n, 1, this.order, this.cos, this.sin)
    transform(h, p, n, n, this.order, this.cos, this.sin)

    const mask = n - 1
    const d = n / PATCH, dHalf = d * 0.5, dd = d * d, ddQuarter = dd * 0.25, d74 = d * 74
    for (let y = 0; y < n; y++) {
      const row = y * n
      const down = ((y - 1) & mask) * n
      const up = ((y + 1) & mask) * n
      for (let x = 0; x < n; x++) {
        const i = row + x
        const l = (x - 1) & mask
        const r = (x + 1) & mask
        const pi = p[i], p2 = pi + pi
        const gx = (h[row + r] - h[row + l]) * dHalf
        const gy = (h[up + x] - h[down + x]) * dHalf
        const xx = 1 + (p[row + l] + p[row + r] - p2) * dd
        const yy = 1 + (p[down + x] + p[up + x] - p2) * dd
        const xy = (p[up + r] - p[up + l] - p[down + r] + p[down + l]) * ddQuarter
        const jacobian = xx * yy - xy * xy
        const inv = 165 / (jacobian > 0.28 ? jacobian : 0.28)
        const i4 = i << 2
        const c2 = 128 + 135 * (1 - jacobian)
        const c3 = 128 + h[i] * 92
        normal[i4] = 128 + (gx * yy - gy * xy) * inv
        normal[i4 + 1] = 128 + (gy * xx - gx * xy) * inv
        normal[i4 + 2] = c2
        normal[i4 + 3] = c3
        geometry[i4] = 128 + (p[row + r] - p[row + l]) * d74
        geometry[i4 + 1] = 128 + (p[up + x] - p[down + x]) * d74
        geometry[i4 + 2] = c2
        geometry[i4 + 3] = c3
      }
    }
    return true
  }

  texel(x, y, channel) {
    const n = this.n, map = this.geometry, mask = n - 1
    const tile = PATCH * this.swellScale
    const u = x * n / tile - 0.5, v = y * n / tile - 0.5
    const i = Math.floor(u), j = Math.floor(v)
    const a = ((i & mask) << 2) + channel
    const b = (((i + 1) & mask) << 2) + channel
    const row = ((j & mask) * n) << 2
    const next = (((j + 1) & mask) * n) << 2
    const fx = u - i, fy = v - j
    return (map[row + a] * (1 - fx) + map[row + b] * fx) * (1 - fy) +
      (map[next + a] * (1 - fx) + map[next + b] * fx) * fy - 128
  }

  sample(point) {
    const n = this.tmp.copy(point)
    for (let j = 0; j < 2; j++) {
      const x = R * n.x, y = R * n.y, z = R * n.z
      let a = n.x ** 4, b = n.y ** 4, c = n.z ** 4
      const norm = 1 / Math.sqrt(a * a + b * b + c * c)
      a *= norm; b *= norm; c *= norm
      const h1 = z + 11.7, h2 = y - 5.3, h3 = x + 4.4, h4 = z + 13.9
      if (j === 1) return (a * this.texel(h1, h2, 3) + b * this.texel(h3, h4, 3) + c * this.texel(x, y, 3)) / 92
      const dx = c * this.texel(x, y, 0) + b * this.texel(h3, h4, 0)
      const dy = c * this.texel(x, y, 1) + a * this.texel(h1, h2, 1)
      const dz = a * this.texel(h1, h2, 0) + b * this.texel(h3, h4, 1)
      n.set(x - dx / 148, y - dy / 148, z - dz / 148).normalize()
    }
  }
}

let sharedSea = null
export function heightAt(point, time = 0) {
  if (!sharedSea) sharedSea = new Sea(64)
  sharedSea.update(time)
  return sharedSea.sample(point)
}
