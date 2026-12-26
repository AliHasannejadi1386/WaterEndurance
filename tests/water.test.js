import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Vector3 } from 'three'
import { WATER_MODES, QUALITY_PRESETS, getQualityProfile, createConfigFromMode, resolveIslandBiome, sunDirectionFromAngles } from '../src/waterConfig.js'
import { Sea } from '../src/waves.js'

test('graphics quality defaults to medium and scales cleanly from low to ultra', () => {
  const cfg = createConfigFromMode('daylight')
  assert.equal(cfg.quality, 'medium')
  assert.equal(cfg.resolutionScale, 1.0)
  assert.equal(cfg.autoScale, true)
  const order = ['low', 'medium', 'high', 'ultra']
  for (const mobile of [false, true]) {
    let prevSegs = 0, prevPixels = 0
    for (const q of order) {
      assert.ok(QUALITY_PRESETS[q])
      const p = getQualityProfile(q, mobile)
      assert.ok(p.oceanSegs > prevSegs, `${q} oceanSegs should increase`)
      assert.ok(p.maxPixels > prevPixels, `${q} maxPixels should increase`)
      prevSegs = p.oceanSegs
      prevPixels = p.maxPixels
    }
  }
})

test('bright weather modes use rocky grassy islands and polar modes use glacial ice', () => {
  assert.equal(resolveIslandBiome(createConfigFromMode('daylight')), 0.0)
  assert.equal(resolveIslandBiome(createConfigFromMode('tropical')), 0.0)
  assert.equal(resolveIslandBiome(createConfigFromMode('sunset')), 0.0)
  assert.equal(resolveIslandBiome(createConfigFromMode('calm')), 0.0)
  assert.equal(resolveIslandBiome(createConfigFromMode('storm')), 0.0)
  assert.equal(resolveIslandBiome(createConfigFromMode('arctic')), 1.0)
  assert.equal(resolveIslandBiome(createConfigFromMode('moonlit')), 1.0)
  assert.equal(resolveIslandBiome({ mode: 'daylight', obstacleStyle: 'ice' }), 1.0)
  assert.equal(resolveIslandBiome({ mode: 'arctic', obstacleStyle: 'rock' }), 0.0)
})

test('all water presets produce valid optical and physical configurations', () => {
  assert.ok(WATER_MODES.length >= 6)
  for (const mode of WATER_MODES) {
    const cfg = createConfigFromMode(mode.id)
    assert.equal(cfg.mode, mode.id)
    assert.equal(cfg.cameraAlign, true)
    assert.ok(cfg.waveHeight > 0 && cfg.waveHeight <= 2.5)
    assert.ok(cfg.exposure > 0.5 && cfg.exposure <= 1.6)
    const dir = sunDirectionFromAngles(cfg.sunElevation, cfg.sunAzimuth)
    const len = Math.hypot(dir[0], dir[1], dir[2])
    assert.ok(Math.abs(len - 1) < 1e-6)
    assert.ok(dir[2] > 0.2)
  }
})

test('Sea responds dynamically to waveHeight, choppiness and windDirection', () => {
  const calmSea = new Sea(64)
  calmSea.setParams({ waveHeight: 0.3, choppiness: 0.3, windDirection: 10, swellScale: 1.0 })
  calmSea.update(1.5)

  const stormSea = new Sea(64)
  stormSea.setParams({ waveHeight: 1.8, choppiness: 1.6, windDirection: 120, swellScale: 0.9 })
  stormSea.update(1.5)

  const p = new Vector3(0.2, 0.3, 0.93).normalize()
  let calmVar = 0, stormVar = 0
  for (let i = 0; i < 20; i++) {
    calmSea.update(i * 0.25)
    stormSea.update(i * 0.25)
    calmVar += Math.abs(calmSea.sample(p))
    stormVar += Math.abs(stormSea.sample(p))
  }
  assert.ok(stormVar > calmVar * 2.5, `Expected storm (${stormVar}) >> calm (${calmVar})`)
})
