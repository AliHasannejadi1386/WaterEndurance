// All effects are synthesized locally. Sources exist only during a run or an effect.
export class Sound {
  constructor() {
    this.ctx = null
    this.motor = null
    this.muted = false
    this.nextUpdate = 0
    document.addEventListener('visibilitychange', () => this.syncOutput())
  }

  unlock() {
    const Context = window.AudioContext || window.webkitAudioContext
    if (!Context || this.muted) return
    if (!this.ctx) {
      try {
        this.ctx = new Context()
      } catch {
        return // A browser may disable audio entirely.
      }
      const ctx = this.ctx
      this.out = ctx.createGain()
      this.out.connect(ctx.destination)
      this.syncOutput()
      this.noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate)
      const samples = this.noise.getChannelData(0)
      for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1
      // The exhaust pulses have several audible harmonics on small phone speakers.
      const harmonics = new Float32Array([0, .45, .26, .65, .16, .08, .36, .12, .04, .13])
      this.exhaust = ctx.createPeriodicWave(new Float32Array(harmonics.length), harmonics)
    }
    if (this.ctx.state !== 'running') this.ctx.resume().catch(() => {})
  }

  setMuted(muted) {
    this.muted = muted
    this.syncOutput()
  }

  syncOutput() {
    if (!this.ctx) return
    const silent = this.muted || document.hidden
    this.out.gain.setTargetAtTime(silent ? 0 : .65, this.ctx.currentTime, .005)
    if (silent) this.stopMotor()
  }

  // Share the noise samples between the spray, mechanical rumble and impacts.
  noiseSource(type, frequency, q, output) {
    const source = this.ctx.createBufferSource()
    source.buffer = this.noise
    source.loop = true
    const filter = this.ctx.createBiquadFilter()
    filter.type = type
    filter.frequency.value = frequency
    filter.Q.value = q
    source.connect(filter).connect(output)
    return source
  }

  startMotor(throttle) {
    const ctx = this.ctx
    const bus = ctx.createGain()
    bus.gain.value = 0
    bus.connect(this.out)
    const engine = ctx.createOscillator()
    engine.setPeriodicWave(this.exhaust)
    engine.frequency.value = 46 + throttle * 37
    engine.connect(bus)
    const rumble = this.noiseSource('lowpass', 480, 1, bus)
    // Slow, irregular fluctuations in RPM keep sustained cruising from droning.
    const flutter = ctx.createGain()
    flutter.gain.value = 65
    flutter.connect(engine.frequency)
    const load = this.noiseSource('lowpass', 12, 0, flutter)
    const spray = ctx.createGain()
    spray.gain.value = 0
    spray.connect(bus)
    const foam = this.noiseSource('bandpass', 2400, .65, spray)
    const sources = [engine, rumble, load, foam]
    for (const source of sources) source.start()
    this.motor = { sources, bus, engine, foam, spray }
    this.nextUpdate = 0
  }

  stopMotor() {
    if (!this.motor) return
    const now = this.ctx.currentTime
    this.motor.bus.gain.setTargetAtTime(0, now, .02)
    for (const source of this.motor.sources) source.stop(now + .12)
    this.motor = null
  }

  update(speed, steerAbs, playing) {
    if (!this.ctx || this.muted || document.hidden || !playing) return this.stopMotor()
    const throttle = Math.min(1, Math.max(0, (speed * 3.6 - 65) / 35))
    if (!this.motor) this.startMotor(throttle)
    const now = this.ctx.currentTime
    if (now < this.nextUpdate) return
    this.nextUpdate = now + 1 / 30
    const { bus, engine, foam, spray } = this.motor
    bus.gain.setTargetAtTime(.14 + throttle * .06, now, .08)
    engine.frequency.setTargetAtTime(46 + throttle * 37 - steerAbs * 2, now, .095)
    foam.playbackRate.setTargetAtTime(.83 + throttle * .35, now, .12)
    spray.gain.setTargetAtTime(.52 + throttle * .23 + steerAbs * .56, now, .09)
  }

  burst(delay, type, hz, q, peak, attack, duration) {
    const start = this.ctx.currentTime + delay
    const envelope = this.ctx.createGain()
    envelope.connect(this.out)
    envelope.gain.setValueAtTime(0, start)
    envelope.gain.linearRampToValueAtTime(peak, start + attack)
    envelope.gain.exponentialRampToValueAtTime(.0001, start + duration)
    const source = this.noiseSource(type, hz, q, envelope)
    source.start(start, Math.random())
    source.stop(start + duration)
  }

  crash() {
    if (!this.ctx || this.muted || document.hidden) return
    this.stopMotor()
    this.burst(0, 'lowpass', 280, 5, 1.9, .004, .6)
    this.burst(.01, 'bandpass', 1200, .9, .75, .005, .28)
    for (let i = 0; i < 6; i++) {
      this.burst(.035 * i, 'bandpass', 2300 + Math.random() * 3500, 17, .85, .002, .14)
    }
    this.burst(.045, 'lowpass', 3400, 0, .48, .1, 1.55)
  }

  meteorSplash(proximity = 1) {
    if (!this.ctx || this.muted || document.hidden) return
    const ctx = this.ctx
    const now = ctx.currentTime
    const gain = Math.min(1, Math.max(0.22, proximity))

    // 1) Deep warm acoustic ocean plunge thump (clean sine pitch drop, zero harsh buzz)
    const sub = ctx.createOscillator()
    const subGain = ctx.createGain()
    sub.type = 'sine'
    sub.frequency.setValueAtTime(118, now)
    sub.frequency.exponentialRampToValueAtTime(34, now + 0.36)
    subGain.gain.setValueAtTime(0.001, now)
    subGain.gain.linearRampToValueAtTime(0.55 * gain, now + 0.015)
    subGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.42)
    sub.connect(subGain).connect(this.out)
    sub.start(now)
    sub.stop(now + 0.44)

    // 2) Sweeping water cavity collapse & splash ("ka-PLOOSH!")
    const splashEnv = ctx.createGain()
    splashEnv.connect(this.out)
    splashEnv.gain.setValueAtTime(0.001, now)
    splashEnv.gain.linearRampToValueAtTime(0.52 * gain, now + 0.035)
    splashEnv.gain.exponentialRampToValueAtTime(0.0001, now + 0.72)
    const splashFilter = ctx.createBiquadFilter()
    splashFilter.type = 'lowpass'
    splashFilter.Q.value = 0.75
    splashFilter.frequency.setValueAtTime(420, now)
    splashFilter.frequency.exponentialRampToValueAtTime(1450, now + 0.09)
    splashFilter.frequency.exponentialRampToValueAtTime(260, now + 0.70)
    const splashSrc = ctx.createBufferSource()
    splashSrc.buffer = this.noise
    splashSrc.loop = true
    splashSrc.connect(splashFilter).connect(splashEnv)
    splashSrc.start(now, Math.random())
    splashSrc.stop(now + 0.74)

    // 3) Soft delayed falling water geyser wash back into the sea
    this.burst(0.18, 'bandpass', 680, 0.55, 0.24 * gain, 0.09, 0.85)
  }

  click() {
    if (this.ctx && !this.muted && !document.hidden) {
      this.burst(0, 'bandpass', 1550, 5, .61, .002, .078)
    }
  }
}
