import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Run, R, beaconCollision } from '../src/run.js'

test('gameplay spawns red sea beacons clear of icebergs and supports beacon collision', () => {
  const run = new Run(101)
  assert.ok(run.beacons.length >= 6)
  for (const b of run.beacons) {
    for (const r of run.rocks) {
      const dist = Math.acos(Math.min(1, Math.max(-1, b.n.dot(r.n)))) * R
      assert.ok(dist > r.r + b.r, `Beacon too close to rock: ${dist}`)
    }
  }
  const nearBeacon = { n: run.n.clone(), r: 1.45 }
  assert.equal(beaconCollision(run, nearBeacon), true)
})

test('anti-straight meteor director spawns meteor ahead when sailing straight for too long', () => {
  const run = new Run(77)
  // Advance past opening distance with empty rocks so we test straight-line detection cleanly
  run.course.rocks = []
  run.rocks = []
  run.beacons = []
  run.distance = 100
  let spawned = null
  for (let i = 0; i < 240 && !spawned; i++) {
    run.tick(1 / 60, 0, false)
    spawned = run.meteors.find(m => m.reason === 'straight')
  }
  assert.ok(spawned, 'Expected straight-line deterrent meteor to spawn')
  assert.equal(spawned.impacted, false)
  // Advance until impact and verify splash event triggers
  let splashed = false
  for (let i = 0; i < 160; i++) {
    run.tick(1 / 60, 0.8, false) // steer away to dodge
    const sp = run.consumeSplashes()
    if (sp && sp.length > 0) splashed = true
  }
  assert.ok(splashed, 'Expected meteor impact splash event')
})

test('anti-360-loop meteor director spawns meteor on turning arc when circling continuously', () => {
  const run = new Run(88)
  run.course.rocks = []
  run.rocks = []
  run.beacons = []
  run.distance = 100
  let spawned = null
  for (let i = 0; i < 260 && !spawned; i++) {
    run.tick(1 / 60, 1.0, false)
    spawned = run.meteors.find(m => m.reason === 'circle')
  }
  assert.ok(spawned, 'Expected 360-loop deterrent meteor to spawn')
})
