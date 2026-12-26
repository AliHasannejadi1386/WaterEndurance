import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Run, R } from '../src/run.js'
import { Buoyancy } from '../src/buoyancy.js'

const flat = () => 0
const near = (a,b,eps=1e-8) => assert.ok(Math.abs(a-b) < eps, a + ' vs ' + b)

test('hull contacts stay on the globe, and trim follows bow and port elevation', () => {
  const boat = new Buoyancy()
  const run = new Run(34)
  const calm = new Buoyancy().update(run, 1, flat, 0)
  for (let i=0; i<270; i++) {
    run.tick(1/60,0,false)
    const actual = boat.update(run, 1.12, n => {
      near(n.length(), 1)
      return .035 * R * n.dot(run.heading) + .11 * R * n.dot(run.right)
    }, 1/60)
    assert.equal(actual,boat)
    near(actual.pitch - calm.pitch, -.035, .001)
    near(actual.roll, -.11 * .72, .001)
  }
})

test('the hull follows a crest with inertia and settles without bouncing', () => {
  const boat = new Buoyancy()
  const run = new Run(2)
  boat.update(run,1,flat,0)
  const level = boat.heave
  const crest = () => .15
  const dt = 1/60
  boat.update(run,1,crest,dt)
  assert.ok(boat.heave > level && boat.heave < level+.04)
  let last = boat.heave
  boat.update(run,1,flat,dt)
  assert.ok(boat.heave > last)
  for(let i=0; i<75; i++) {
    boat.update(run,1,flat,dt)
    assert.ok(boat.heave >= level)
  }
  near(boat.heave,level)
})

test('throttle raises the bow, banking tracks steering and a fresh run resets inertia', () => {
  const boat = new Buoyancy()
  const run = new Run(4)
  boat.update(run,1,flat,0)
  const initial = {...boat}
  for(let i=0; i<20; i++){
    run.tick(1/60,1,true)
    boat.update(run,1,flat,1/60)
  }
  assert.ok(boat.heave > initial.heave+.06 && boat.pitch < initial.pitch-.05)
  assert.ok(boat.roll > .1 && boat.roll < .3)
  const moving = boat.heave
  boat.update(run,1,()=>1,0)
  assert.equal(boat.heave,moving)
  boat.update(new Run(55),1,flat,0)
  near(boat.heave,initial.heave)
  near(boat.pitch,initial.pitch)
  near(boat.roll,initial.roll)
})

test('response across a sustained wave train is stable from 30 to 120 Hz', () => {
  function simulate(fps){
    const run = new Run(3)
    const boat = new Buoyancy()
    let time = 0
    const wave = n => .25*Math.sin(7*time + R*n.y*.55) + .12*Math.cos(16*time + R*n.x*2)
    for(let i=0; i<=fps*4; i++){
      time=i/fps
      boat.update(run, 1, wave, 1/fps)
      assert.ok(Math.abs(boat.pitch)<.24 && Math.abs(boat.roll)<.2 && Math.abs(boat.heave)<.5)
      assert.ok(boat.heave >= wave(run.n)-.26)
    }
    return boat
  }
  const slow=simulate(30), fast=simulate(120)
  near(slow.heave, fast.heave, .05)
  near(slow.pitch, fast.pitch, .02)
  near(slow.roll, fast.roll, .02)
})
