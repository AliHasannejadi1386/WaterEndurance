import assert from 'node:assert/strict'
import test from 'node:test'
import {Run,R} from '../src/run.js'

test('straight opening has clearance then requires steering',()=>{
  for(let i=0;i<40;i++){
    const game=new Run(i)
    for(let j=0;j<320;j++)if(game.tick(1/60,0,!!(i%2)))break
    assert.ok(game.distance>58&&game.distance<70)
  }
})

test('finite field, stability, hidden spawns and clearance after several km',()=>{
  for(const seed of [0,41,990]) {
    const run=new Run(seed)
    let lastID=run.course.id, spikeCount=0
    const initial=run.rocks.length
    for(let j=0;j<14400;j++){
      run.tick(1/60,Math.sin(j*.0063)*.17,true)
      if(run.course.id===lastID)continue
      assert.ok(run.rocks.length<95)
      for(const r of run.rocks){
        if(r.id<=lastID)continue
        const range=Math.acos(run.n.dot(r.n))*R
        if(r.spike){
          assert.ok(range>=40.9&&r.show===0&&r.rise===0)
          spikeCount++
        }else assert.ok(range>R*1.95)
        for(const other of run.rocks){
          if(other===r)continue
          assert.ok(Math.acos(r.n.dot(other.n))*R>=r.r+other.r+7.59)
        }
      }
      lastID=run.course.id
    }
    assert.ok(spikeCount>10)
    assert.ok(run.rocks.length>initial*1.32)
  }
})

test('visible warning precedes gradual emergence',()=>{
  const run=new Run(52)
  let spike
  for(let j=0;j<250&&!spike;j++){
    run.tick(1/60,0,true)
    spike=run.rocks.find(r=>r.spike)
  }
  assert.ok(spike)
  for(let frame=1;frame<76;frame++){
    const last=spike.rise
    run.tick(1/60,0,true)
    if(frame===31)assert.ok(spike.show===1&&spike.rise===0)
    assert.ok(spike.rise>=last&&spike.rise-last<.06)
  }
  assert.equal(spike.rise,1)
})
