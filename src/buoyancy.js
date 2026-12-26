import { Vector3 } from 'three'
import { R, clamp } from './run.js'

// Exact critically damped response for a constant load over the frame.
// Separate velocities let the hull carry momentum after leaving a crest.
class Suspension {
  constructor() {
    this.value = 0
    this.velocity = 0
  }

  advance(target, rate, dt, reset) {
    if (reset) {
      this.value = target
      this.velocity = 0
    } else {
      const error = this.value - target
      const impulse = this.velocity + rate * error
      const decay = Math.exp(-rate * dt)
      this.value = target + (error + impulse * dt) * decay
      this.velocity = (this.velocity - rate * impulse * dt) * decay
    }
    return this.value
  }
}

export class Buoyancy {
  constructor() {
    this.heave = this.pitch = this.roll = 0
    this.lift = new Suspension()
    this.trim = new Suspension()
    this.bank = new Suspension()
    this.point = new Vector3()
    this.run = null
  }

  sample(game, sampleHeight, along, across) {
    this.point.copy(game.n).multiplyScalar(R)
      .addScaledVector(game.heading, along)
      .addScaledVector(game.right, across)
      .normalize()
    return sampleHeight(this.point)
  }

  update(game, scale, sampleHeight, dt) {
    const reset = game !== this.run
    if (!reset && dt <= 0) return this
    this.run = game
    const { boost, turn, launch } = game

    // Three pairs of hull contacts plus the keel. The bow is narrower,
    // and the stern and midship carry more of the load when planing.
    const fp = this.sample(game, sampleHeight, 2.15 * scale, -.46 * scale)
    const fs = this.sample(game, sampleHeight, 2.15 * scale,  .46 * scale)
    const mp = this.sample(game, sampleHeight, 0, -.87 * scale)
    const ms = this.sample(game, sampleHeight, 0,  .87 * scale)
    const ap = this.sample(game, sampleHeight, -2.05 * scale, -.76 * scale)
    const as = this.sample(game, sampleHeight, -2.05 * scale,  .76 * scale)
    const keel = sampleHeight(game.n)
    const bow = (fp + fs) * .5
    const middle = (mp + ms + 2 * keel) * .25
    const stern = (ap + as) * .5
    const support = middle * .52 + bow * (.22 - .045 * boost) + stern * (.26 + .045 * boost)
    const lift = .051 + .071 * boost + .14 * launch
    const height = support + scale * lift + .17 * (Math.max(keel, bow, stern) - support)

    // The model's local +Z is the bow and +X is port. Roll is estimated
    // by fitting a slope to both chines, weighted by their lever arms.
    const slope = (.46 * (fp - fs) + .87 * (mp - ms) + .76 * (ap - as)) / (3.0922 * scale)
    const trim = clamp((stern - bow) / (4.2 * scale), -.16, .15)
    const pitch = trim - .066 - .038 * boost - .163 * launch
    const roll = clamp(.72 * slope, -.155, .155) + turn * (.084 + .013 * boost)

    // Pressure builds more quickly under a rising bow than the hull
    // settles back into a trough. Avoid passing through a short steep crest.
    const rise = height > this.heave
    this.heave = this.lift.advance(height, rise ? 32 : 20, dt, reset)
    const floor = Math.max(keel - .26 * scale, middle - .16 * scale)
    if (this.heave < floor) {
      this.lift.value = this.heave = floor
      this.lift.velocity = Math.max(0, this.lift.velocity)
    }
    this.pitch = this.trim.advance(pitch, 19, dt, reset)
    this.roll = this.bank.advance(roll, 15, dt, reset)
    return this
  }
}
