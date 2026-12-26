import {test} from 'node:test'
import assert from 'node:assert/strict'
import {Vector3} from 'three'
import {Run,R,CRUISE,FAST,collision} from '../src/run.js'
import {heightAt} from '../src/waves.js'

function freeRun(){
  const run=new Run(42)
  run.course={rocks:[],update(){}}
  return run
}

test('cruise is 65 km/h, full throttle is 100 and release returns to cruise',()=>{
  const run=freeRun()
  for(let i=0;i<120;i++)run.tick(1/120,0,false)
  assert.ok(Math.abs(run.distance-65/3.6)<1e-8)
  for(let i=0;i<420;i++)run.tick(1/120,0,true)
  assert.equal(run.speed,FAST)
  assert.equal(run.speed*3.6,100)
  for(let i=0;i<420;i++)run.tick(1/120,0,false)
  assert.equal(run.speed,CRUISE)
  assert.equal(run.speed*3.6,65)
})

test('full rotations, lateral slip and heading held after steering is released',()=>{
  for(const sign of [-1,1]){
    const run=freeRun()
    for(let i=0;i<440;i++)run.tick(1/120,sign,true)
    assert.ok(sign*run.angle>Math.PI*2)
    assert.ok(sign*(run.angle-run.bearing)>.32)
    for(let i=0;i<200;i++)run.tick(1/120,0,false)
    const heading=run.angle
    assert.ok(Math.abs(run.bearing-run.angle)<.001)
    for(let i=0;i<500;i++)run.tick(1/120,0,false)
    assert.ok(Math.abs(heading-run.angle)<.00001)
  }
})

test('straight sailing around the sphere returns to the start, even across poles',()=>{
  const run=freeRun()
  const lap=2*Math.PI*R/CRUISE
  for(let i=0;i<3000;i++)run.tick(lap/3000,0,false)
  assert.ok(run.n.distanceTo(new Vector3(0,0,1))<1e-9)
  assert.ok(run.heading.distanceTo(new Vector3(0,1,0))<1e-9)
  assert.ok(Math.abs(run.distance-2*Math.PI*R)<1e-7)
})

test('collision capsule rotates with bow and ignores submerged obstacles',()=>{
  const run=freeRun()
  const rock={n:new Vector3(2.48,2.48,R).normalize(),r:1,rise:1}
  assert.equal(collision(run,rock),false)
  run.angle=Math.PI*.25
  run.directions()
  assert.equal(collision(run,rock),true)
  rock.rise=0
  assert.equal(collision(run,rock),false)
})

test('real wave elevation changes over time while anchored in one position',()=>{
  const p=new Vector3(0,0,1)
  const heights=Array.from({length:450},(_,i)=>heightAt(p,i/60))
  assert.ok(Math.max(...heights)-Math.min(...heights)>.8)
  for(let i=1;i<heights.length;i++)assert.ok(Math.abs(heights[i]-heights[i-1])<.08)
})
