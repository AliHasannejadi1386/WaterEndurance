import { Vector3, Quaternion } from 'three'
import { Course } from './course.js'

export const R = 42
export const CRUISE = 65 / 3.6
export const FAST = 100 / 3.6
export const clamp = (x, a, b) => Math.min(b, Math.max(a, x))
export const smooth = (a, b, t) => {
  const x = clamp((t - a) / (b - a), 0, 1)
  return x * x * (3 - 2 * x)
}
export const approach = (a, b, rate, dt) => a + (b - a) * (1 - Math.exp(-dt * rate))

// The trail stores water contact positions on the globe, not in camera space.
export const TRAIL = 128, STEP = 0.51
class Track {
  constructor() {
    this.history = Array.from({ length: TRAIL }, () => ({
      n: new Vector3(), right: new Vector3(), hull: new Vector3(), slip: 0, boost: 0, time: 0,
    }))
    this.head = 0
    this.gap = 0
  }
  write(n, velocity, heading, slip, boost, time) {
    this.head = (this.head + 1) % TRAIL
    const p = this.history[this.head]
    p.n.copy(n)
    p.right.crossVectors(velocity, n).normalize()
    p.hull.copy(heading)
    p.slip = slip
    p.boost = boost
    p.time = time
  }
}

const tmp = new Vector3(), tmp2 = new Vector3(), tmp3 = new Vector3(), q = new Quaternion()
const pVel = new Vector3(), pAxis = new Vector3(), pRot = new Quaternion()
const mTangA = new Vector3(), mTangB = new Vector3(), mPred = new Vector3()

export function collision(boat, rock) {
  if (rock.rise < 0.26) return false
  const dr = rock.r + 3.75
  if (boat.n.dot(rock.n) < 1 - dr * dr / (2 * R * R)) return false
  const forward = R * rock.n.dot(boat.heading)
  const side = R * rock.n.dot(boat.right)
  const radius = 1.00 + rock.r * 0.92 * rock.rise
  return side * side + Math.max(0, Math.abs(forward) - 2.17) ** 2 < radius * radius
}

export function beaconCollision(boat, beacon) {
  const dr = beacon.r + 3.6
  if (boat.n.dot(beacon.n) < 1 - dr * dr / (2 * R * R)) return false
  const forward = R * beacon.n.dot(boat.heading)
  const side = R * beacon.n.dot(boat.right)
  const radius = 0.95 + beacon.r * 0.9
  return side * side + Math.max(0, Math.abs(forward) - 2.1) ** 2 < radius * radius
}

function demoIce() {
  return [
    [-23, 16, 6.6, 8.4], [18, 26, 4.2, 5.6], [27, 1, 6.7, 9.3],
    [-27, -13, 4.8, 5.9], [16, -18, 3.8, 4.2], [-2, 36, 3.9, 6.8],
    [44, -19, 5.1, 7.4], [-49, 2, 5.2, 7.3], [8, -42, 5.1, 6.5],
    [39, 37, 5.6, 7.7], [-26, 53, 4.8, 8.1], [-13, -34, 2.1, 2.3],
    [5, 17, 1.7, 2.3], [-16, 6, 2.1, 3.4],
  ].map(([x, s, r, h], id) => ({
    n: new Vector3(Math.sin(x / R), Math.cos(x / R) * Math.sin(s / R), Math.cos(x / R) * Math.cos(s / R)),
    r, h, id: id + 211, spike: false, show: 1, rise: 1,
  }))
}

function demoBeacons() {
  // Iconic red maritime sea beacons floating on the left & upper-right of the menu globe
  return [
    [-29, 2, 1.15, 0.4],
    [15, 11, 1.0, 2.5],
    [25, -28, 1.05, 4.1],
  ].map(([x, s, scale, phase], id) => ({
    id: id + 1,
    n: new Vector3(Math.sin(x / R), Math.cos(x / R) * Math.sin(s / R), Math.cos(x / R) * Math.cos(s / R)),
    r: 1.45 * scale,
    scale,
    phase,
  }))
}

function createGameplayBeacons(course, seed) {
  let s = (seed ^ 0x9e3779b9) >>> 0
  const rand = () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296 }
  const beacons = []
  const start = new Vector3(0, 0, 1)
  const north = new Vector3(0, 1, 0)
  // Place one iconic visible red sea beacon off to the left of the opening run
  // (safely clear of the straight opening corridor!) so players see it right away.
  const scenicCandidates = [
    [-18, 28], [-22, 10], [19, 30], [-25, -18],
  ]
  for (const [x, y] of scenicCandidates) {
    const lat = x / R, lon = y / R
    const pt = new Vector3(Math.sin(lat), Math.cos(lat) * Math.sin(lon), Math.cos(lat) * Math.cos(lon)).normalize()
    if (course.fits(pt, 2.2, 6.2)) {
      beacons.push({ id: beacons.length + 1, n: pt, r: 1.5, scale: 1.05, phase: rand() * 6.28 })
      if (beacons.length >= 2) break
    }
  }

  for (let attempt = 0; attempt < 260 && beacons.length < 9; attempt++) {
    const z = 2 * rand() - 1, theta = rand() * Math.PI * 2, k = Math.sqrt(1 - z * z)
    const pt = new Vector3(k * Math.sin(theta), k * Math.cos(theta), z)
    // Keep the opening straight corridor (x≈0, y in [0..75]) completely clear of beacons
    const forwardDist = Math.acos(clamp(start.dot(pt), -1, 1)) * R
    if (forwardDist < 18) continue
    if (pt.z > 0 && Math.abs(pt.x * R) < 9.5 && pt.dot(north) > 0 && forwardDist < 76) continue
    if (!course.fits(pt, 2.0, 6.5)) continue
    let tooClose = false
    for (const other of beacons) {
      if (pt.dot(other.n) > Math.cos(24 / R)) { tooClose = true; break }
    }
    if (tooClose) continue
    const scale = 0.94 + rand() * 0.22
    beacons.push({ id: beacons.length + 1, n: pt, r: 1.45 * scale, scale, phase: rand() * 6.28 })
  }
  return beacons
}

// Predict where the boat will be in `leadTime` seconds along either a straight
// geodesic OR its current turning circular arc on the sphere (zero GC allocations).
function predictBoatPosition(run, leadTime, useTurnArc, out) {
  const steps = 10
  const h = leadTime / steps
  const p = out.copy(run.n)
  const e = tmp2.copy(run.east)
  const no = tmp3.copy(run.north)
  let ang = run.bearing
  const yawRate = useTurnArc ? clamp(run.turn, -2.2, 2.2) : 0
  for (let i = 0; i < steps; i++) {
    ang += yawRate * h
    pVel.copy(no).multiplyScalar(Math.cos(ang)).addScaledVector(e, Math.sin(ang)).normalize()
    pAxis.crossVectors(p, pVel).normalize()
    pRot.setFromAxisAngle(pAxis, (run.speed * h) / R)
    p.applyQuaternion(pRot).normalize()
    e.applyQuaternion(pRot)
    no.crossVectors(p, e).normalize()
    e.crossVectors(no, p).normalize()
  }
  return p
}

export class Run {
  constructor(seed = Math.random() * 4294967296, demo = false) {
    this.demo = demo
    this.seed = seed >>> 0
    this.distance = this.time = this.boost = this.turn = this.launch = 0
    this.angle = this.bearing = demo ? 0.49 : 0
    this.speed = CRUISE
    this.n = new Vector3(0, 0, 1)
    this.east = new Vector3(1, 0, 0)
    this.north = new Vector3(0, 1, 0)
    this.heading = new Vector3()
    this.velocity = new Vector3()
    this.right = new Vector3()
    this.directions()

    this.track = new Track()
    const n = this.n.clone(), tangent = this.heading.clone(), history = []
    for (let i = 0; i < TRAIL; i++) {
      history.push([n.clone(), tangent.clone()])
      q.setFromAxisAngle(tmp.crossVectors(tangent, n).normalize(), STEP / R)
      n.applyQuaternion(q)
      tangent.applyQuaternion(q)
      if (demo) tangent.applyAxisAngle(n, 0.022 * Math.sin(i * 0.036))
    }
    for (let i = TRAIL - 1; i >= 0; i--) {
      const [p, v] = history[i]
      this.track.write(p, v, v, 0, 0, -i * STEP / CRUISE)
    }

    // Meteor director state (anti-straight & anti-360-circle + scenic menu demo)
    this.meteors = []
    this.meteorId = 0
    this.straightTime = 0
    this.circleAccum = 0
    this.meteorCooldown = 0
    this.nextTacticalMeteor = 4.6
    this.meteorShake = 0
    this.pendingSplashes = []
    this.demoMeteorTimer = 1.6

    if (demo) {
      this.rocks = demoIce()
      this.beacons = demoBeacons()
    } else {
      this.course = new Course(seed)
      this.course.update(this.n, this.velocity, 0, 0)
      this.rocks = this.course.rocks
      this.beacons = createGameplayBeacons(this.course, this.seed)
    }
  }

  rand() {
    this.seed = (Math.imul(this.seed, 1664525) + 1013904223) >>> 0
    return this.seed / 4294967296
  }

  directions() {
    this.heading.copy(this.north).multiplyScalar(Math.cos(this.angle)).addScaledVector(this.east, Math.sin(this.angle))
    this.right.crossVectors(this.heading, this.n)
    this.velocity.copy(this.north).multiplyScalar(Math.cos(this.bearing)).addScaledVector(this.east, Math.sin(this.bearing))
  }

  hasClearWater(point, pad = 4.2) {
    for (const rock of this.rocks) {
      const min = rock.r + pad
      if (point.dot(rock.n) > Math.cos(min / R)) return false
    }
    for (const b of this.beacons) {
      const min = b.r + pad
      if (point.dot(b.n) > Math.cos(min / R)) return false
    }
    return true
  }

  spawnMeteor(targetPoint, reason = 'tactical', lethal = true, fallTime = 1.85) {
    if (this.meteors.length >= 5) return null
    const target = targetPoint.clone().normalize()
    // Build a dramatic diagonal atmospheric-entry vector (~24° off local surface normal)
    mTangA.set(0, 1, 0)
    if (Math.abs(target.y) > 0.9) mTangA.set(1, 0, 0)
    mTangA.cross(target).normalize()
    mTangB.crossVectors(target, mTangA).normalize()
    const az = this.rand() * Math.PI * 2
    const entryDir = target.clone()
      .addScaledVector(mTangA, Math.cos(az) * 0.42)
      .addScaledVector(mTangB, Math.sin(az) * 0.42)
      .normalize()
    const meteor = {
      id: ++this.meteorId,
      n: target,
      entryDir,
      age: 0,
      fallTime,
      altitude: 62,
      impacted: false,
      impactAge: 0,
      radius: 3.4,
      reason,
      lethal,
    }
    this.meteors.push(meteor)
    return meteor
  }

  updateMeteors(dt) {
    this.meteorShake = Math.max(0, this.meteorShake - dt * 2.2)
    let hit = null
    for (let i = this.meteors.length - 1; i >= 0; i--) {
      const m = this.meteors[i]
      m.age += dt
      if (!m.impacted) {
        const u = clamp(m.age / m.fallTime, 0, 1)
        // Accelerating plunge from outer space into the ocean surface
        m.altitude = 62 * Math.pow(1 - u, 1.55)
        if (m.age >= m.fallTime) {
          m.impacted = true
          m.altitude = 0
          m.impactAge = 0
          const dist = Math.acos(clamp(this.n.dot(m.n), -1, 1)) * R
          const prox = clamp(1 - dist / 46, 0.2, 1)
          this.pendingSplashes.push({ dist, prox })
          this.meteorShake = Math.max(this.meteorShake, prox * 0.85)
        }
      } else {
        m.impactAge += dt
        if (m.lethal && m.impactAge <= 0.24) {
          const dist = Math.acos(clamp(this.n.dot(m.n), -1, 1)) * R
          if (dist < m.radius + 0.95) hit = m
        }
        if (m.impactAge > 3.7) {
          this.meteors.splice(i, 1)
        }
      }
    }
    return hit
  }

  consumeSplashes() {
    if (!this.pendingSplashes.length) return null
    const copy = this.pendingSplashes.slice()
    this.pendingSplashes.length = 0
    return copy
  }

  // Scenic periodic meteor in menu demo mode (safe open ocean spot upper-left of boat)
  tickDemo(dt) {
    if (!this.demo || dt <= 0) return
    this.demoMeteorTimer -= dt
    if (this.demoMeteorTimer <= 0 && this.meteors.length === 0) {
      this.demoMeteorTimer = 6.2
      const spots = [[-11, 20], [-20, -4], [8, -6]]
      const [x, s] = spots[this.meteorId % spots.length]
      const pt = new Vector3(Math.sin(x / R), Math.cos(x / R) * Math.sin(s / R), Math.cos(x / R) * Math.cos(s / R)).normalize()
      this.spawnMeteor(pt, 'demo', false, 1.9)
    }
    this.updateMeteors(dt)
  }

  tick(dt, steer, gas, customTargetSpeed = null) {
    if (dt <= 0) return null
    const target = customTargetSpeed !== null ? customTargetSpeed : (gas ? FAST : CRUISE)
    const oldSpeed = this.speed
    this.speed = approach(this.speed, target, customTargetSpeed !== null ? 2.4 : (gas ? 3.9 : 4.7), dt)
    if (Math.abs(this.speed - target) < 0.001) this.speed = target
    this.boost = clamp((this.speed - CRUISE) / (FAST - CRUISE), 0, 1)
    this.launch = approach(this.launch, Math.max(0, (this.speed - oldSpeed) / (dt * 36)), 10, dt)

    // Crisp agile hull grip: minimal sideways skid so threading tight rock gaps feels effortless!
    const desired = clamp(steer, -1, 1) * (2.48 - 0.34 * this.boost)
    this.turn = approach(this.turn, desired, steer ? 13.5 : 18.0, dt)
    this.angle += this.turn * dt
    this.bearing = approach(this.bearing, this.angle, 9.2 - 3.1 * this.boost, dt)
    const travel = (oldSpeed + this.speed) * 0.5 * dt
    this.distance += travel
    this.time += dt
    this.directions()

    // Parallel transport keeps a consistent steering reference across both poles.
    q.setFromAxisAngle(tmp.crossVectors(this.n, this.velocity).normalize(), travel / R)
    this.n.applyQuaternion(q).normalize()
    this.east.applyQuaternion(q)
    this.north.crossVectors(this.n, this.east).normalize()
    this.east.crossVectors(this.north, this.n)
    this.directions()

    const track = this.track
    track.gap += travel
    while (track.gap >= STEP) {
      track.gap -= STEP
      const p = tmp.copy(this.n).addScaledVector(this.velocity, -track.gap / R).normalize()
      track.write(p, this.velocity, this.heading, this.angle - this.bearing, this.boost, this.time - track.gap / this.speed)
    }

    const realCourse = this.course instanceof Course
    this.course.update(this.n, this.velocity, this.distance, dt)
    this.rocks = this.course.rocks

    for (const rock of this.rocks) if (collision(this, rock)) return rock

    if (realCourse) {
      for (const beacon of this.beacons) if (beaconCollision(this, beacon)) return beacon

      // Smart Predictive Meteor Director:
      // Discourages straight-line cruising & endless 360-degree circling so players weave actively!
      if (this.distance > 78) {
        this.meteorCooldown = Math.max(0, this.meteorCooldown - dt)
        this.nextTacticalMeteor -= dt

        // 1) Straight-line detector
        if (Math.abs(this.turn) < 0.42) {
          this.straightTime += dt
        } else {
          this.straightTime *= Math.exp(-dt * 2.4)
        }

        // 2) Continuous 360-degree loop / circle detector
        if (Math.abs(this.turn) >= 0.45) {
          if (this.circleAccum !== 0 && Math.sign(this.turn) !== Math.sign(this.circleAccum)) {
            this.circleAccum = approach(this.circleAccum, 0, 5.5, dt)
          } else {
            this.circleAccum += this.turn * dt
          }
        } else {
          this.circleAccum = approach(this.circleAccum, 0, 1.35, dt)
        }

        const pred = mPred
        let spawned = false
        if (Math.abs(this.circleAccum) >= 3.35 && this.meteorCooldown <= 0) {
          // Player is looping in a circle — predict along their circular arc and drop a meteor on their loop!
          predictBoatPosition(this, 1.70, true, pred)
          if (this.hasClearWater(pred, 3.6)) {
            this.spawnMeteor(pred, 'circle', true, 1.75)
            this.circleAccum = 0
            this.meteorCooldown = 1.6
            this.nextTacticalMeteor = Math.max(this.nextTacticalMeteor, 2.8)
            spawned = true
          }
        } else if (this.straightTime >= 2.35 && this.meteorCooldown <= 0) {
          // Player is cruising straight — drop a meteor directly ahead in their straight lane!
          predictBoatPosition(this, 1.85, false, pred)
          if (this.hasClearWater(pred, 3.6)) {
            this.spawnMeteor(pred, 'straight', true, 1.85)
            this.straightTime = 0
            this.meteorCooldown = 1.7
            this.nextTacticalMeteor = Math.max(this.nextTacticalMeteor, 3.0)
            spawned = true
          }
        }

        if (!spawned && this.nextTacticalMeteor <= 0 && this.meteorCooldown <= 0) {
          const difficulty = 1 - Math.exp(-this.distance / 740)
          predictBoatPosition(this, 1.85, Math.abs(this.turn) > 0.6, pred)
          // Slight organic lateral offset so ambient meteors create thrilling weaving lines
          const offset = (this.rand() - 0.5) * 6.5
          const sideVec = tmp.crossVectors(this.velocity, this.n).normalize()
          pred.addScaledVector(sideVec, offset / R).normalize()
          if (this.hasClearWater(pred, 3.8)) {
            this.spawnMeteor(pred, 'tactical', true, 1.95 - 0.25 * difficulty)
            this.meteorCooldown = 1.5
            this.nextTacticalMeteor = 5.4 - 2.1 * difficulty + this.rand() * 2.2
          } else {
            this.nextTacticalMeteor = 0.6
          }
        }
      }

      const meteorHit = this.updateMeteors(dt)
      if (meteorHit) return meteorHit
    }

    return null
  }
}
