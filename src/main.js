import { Run, clamp } from './run.js'
import { makeView } from './view.js'
import { Sound } from './sound.js'
import { loadWaterConfig } from './waterConfig.js'
import { initWaterUI } from './waterUI.js'

const $ = id => document.getElementById(id)
const body = document.body
const mobile = matchMedia('(pointer:coarse)').matches || navigator.maxTouchPoints > 0
const sound = new Sound()
const keys = new Set()
const touchBoost = new Set()
let pointer = null, rightDown = false
let mode = 'menu', run = new Run(0, true), impact = -1, loaded = false
let waterUI = null, viewRef = null, forceRedraw = false

const waterConfig = loadWaterConfig()
const km = meters => (meters / 1000).toFixed(3)

function save(key, value) {
  try { localStorage.setItem('curve.' + key, value) } catch {}
}
function read(key) {
  try { return localStorage.getItem('curve.' + key) } catch { return null }
}

let best = Number(read('best')) || 0
function showBest() {
  for (const node of document.querySelectorAll('.best')) node.textContent = km(best)
}
function updateSound(muted) {
  sound.setMuted(muted)
  $('sound').querySelector('use').setAttribute('href', muted ? '#muteIcon' : '#audioIcon')
  $('sound').setAttribute('aria-label', muted ? 'Enable sound' : 'Mute')
}
updateSound(read('mute') === 'yes')
showBest()

function inputType(type) {
  body.classList.toggle('touch', type === 'touch')
  body.classList.toggle('mouse', type === 'mouse')
}
inputType(mobile ? 'touch' : 'keyboard')

function clearInput() {
  keys.clear()
  pointer = null
  rightDown = false
  touchBoost.clear()
  $('gas').classList.remove('active')
}

function state(next) {
  mode = body.dataset.state = next
  clearInput()
  if (mode === 'playing' || mode === 'crash') waterUI?.close()
  if (mode !== 'playing') sound.update(0, 0, false)
  if (mode === 'paused' || mode === 'over') {
    $('heading').textContent = mode === 'paused' ? 'PAUSED' : 'GAME OVER'
    $('continue').textContent = mode === 'paused' ? 'RESUME' : 'RETRY'
    $('finalScore').textContent = km(run.distance)
    $('bestLabel').textContent = mode === 'over' && run.distance > best ? 'NEW BEST' : 'BEST'
    if (mode === 'over' && run.distance > best) {
      best = run.distance
      save('best', best)
      showBest()
    }
  }
}

function start() {
  if (!loaded || innerHeight > innerWidth) return
  waterUI?.close()
  if (mode === 'menu' || mode === 'over') {
    run = new Run()
    $('score').textContent = km(0)
    $('speed').textContent = String(Math.round(run.speed * 3.6))
    impact = -1
  }
  state('playing')
}

function pause() {
  if (mode === 'playing') state('paused')
}

function click(id, fn) {
  const el = $(id)
  if (!el) return
  el.addEventListener('click', () => {
    fn()
    sound.unlock()
    sound.click()
    el.blur()
  })
}

click('play', start)
click('pause', pause)
click('continue', start)
click('home', () => {
  waterUI?.close()
  run = new Run(0, true)
  impact = -1
  state('menu')
})
click('sound', () => {
  updateSound(!sound.muted)
  save('mute', sound.muted ? 'yes' : 'no')
})
click('openWater', () => waterUI?.open('waves'))
click('waterBtn', () => waterUI?.toggle())
click('pauseWater', () => waterUI?.open('modes'))

if (!document.fullscreenEnabled) $('screen').hidden = true
$('screen').style.display = document.fullscreenEnabled ? '' : 'none'
click('screen', async () => {
  try {
    if (document.fullscreenElement) await document.exitFullscreen()
    else await document.documentElement.requestFullscreen()
  } catch {}
})
document.addEventListener('fullscreenchange', () => {
  const full = !!document.fullscreenElement
  $('screen').setAttribute('aria-label', full ? 'Exit fullscreen' : 'Fullscreen')
  $('screen').querySelector('use').setAttribute('href', full ? '#reduceIcon' : '#expandIcon')
})

waterUI = initWaterUI(
  waterConfig,
  cfg => {
    viewRef?.applyConfig(cfg)
    waterUI?.syncUI()
    forceRedraw = true
  },
  () => {
    sound.unlock()
    sound.click()
  }
)

window.addEventListener('keydown', e => {
  if (e.ctrlKey || e.altKey || e.metaKey || e.repeat) return
  if (e.code === 'Escape' || e.code === 'KeyP') {
    if (waterUI?.isOpen()) {
      waterUI.close()
      return
    }
    if (mode === 'paused') start()
    else pause()
  }
  if (
    (e.code === 'Space' || e.code === 'Enter') &&
    !waterUI?.isOpen() &&
    !e.target.closest('button, input, #waterPanel') &&
    ['menu', 'paused', 'over'].includes(mode)
  ) {
    e.preventDefault()
    sound.unlock()
    start()
  }
  if (['KeyW', 'KeyA', 'KeyD', 'ArrowLeft', 'ArrowRight', 'ArrowUp'].includes(e.code) && !e.target.closest('input')) {
    e.preventDefault()
    inputType('keyboard')
    keys.add(e.code)
  }
})
window.addEventListener('keyup', e => keys.delete(e.code))
window.addEventListener('pointerdown', e => inputType(e.pointerType === 'mouse' ? 'mouse' : 'touch'), true)

// Zero-origin drag steering:
// Touching anywhere sets that exact point as 0 (no drift/turn while holding still).
// Moving left or right from the touch origin smoothly steers proportionally.
$('helm').addEventListener('pointerdown', e => {
  if (mode !== 'playing' || pointer || !(e.button === 0 || e.button === 2)) return
  const mouse = e.pointerType === 'mouse'
  if (mouse) rightDown = !!(e.buttons & 2)
  pointer = {
    id: e.pointerId,
    x: e.clientX,
    steer: 0,
    mouse,
  }
  $('helm').setPointerCapture(e.pointerId)
})

$('helm').addEventListener('pointermove', e => {
  if (pointer?.id !== e.pointerId) return
  if (pointer.mouse) {
    rightDown = !!(e.buttons & 2)
    if (!(e.buttons & 1)) {
      pointer.steer = 0
      pointer.x = e.clientX
      return
    }
  }
  const delta = e.clientX - pointer.x
  const deadzone = 5.5
  const radius = clamp(innerHeight * 0.20, 52, 118)
  if (Math.abs(delta) <= deadzone) {
    pointer.steer = 0
  } else {
    const active = delta - Math.sign(delta) * deadzone
    const norm = clamp(active / (radius - deadzone), -1, 1)
    pointer.steer = Math.sign(norm) * Math.pow(Math.abs(norm), 1.18)
    if (Math.abs(delta) > radius) {
      pointer.x = e.clientX - Math.sign(delta) * radius
    }
  }
})

$('gas').addEventListener('pointerdown', e => {
  if (mode !== 'playing') return
  $('gas').setPointerCapture(e.pointerId)
  touchBoost.add(e.pointerId)
  $('gas').classList.add('active')
})

for (const event of ['pointerup', 'pointercancel', 'lostpointercapture']) {
  window.addEventListener(event, e => {
    if (pointer?.id === e.pointerId) { pointer = null; rightDown = false }
    touchBoost.delete(e.pointerId)
    if (!touchBoost.size) $('gas').classList.remove('active')
  })
}

// When two mouse buttons overlap, browsers only send a pointerup for the last.
window.addEventListener('mousedown', e => {
  if (mode === 'playing' && pointer?.mouse) {
    rightDown = !!(e.buttons & 2)
    if (e.button === 0) { pointer.x = e.clientX; pointer.steer = 0 }
  }
})
window.addEventListener('mouseup', e => {
  if (e.button === 2) rightDown = false
  if (e.button === 0 && pointer?.mouse) pointer.steer = 0
})
window.addEventListener('contextmenu', e => e.preventDefault())
window.addEventListener('blur', pause)
window.addEventListener('resize', () => { if (innerWidth < innerHeight) pause() })
document.addEventListener('visibilitychange', () => { if (document.hidden) pause() })

async function boot() {
  const view = await makeView($('ocean'), mobile, waterConfig)
  viewRef = view
  view.draw(run, 0, impact)
  loaded = true
  $('play').disabled = false
  body.classList.remove('loading')
  try { window.CurveAndroid?.postMessage('ready') } catch {}
  let last = performance.now(), previousMode
  window.addEventListener('resize', () => { previousMode = null; waterUI?.syncUI() })

  // Optional deterministic director interface (dormant unless explicitly enabled externally)
  if (window.__WATER_ENDURANCE_DIRECTOR__) {
    window.__WATER_ENDURANCE_DIRECTOR__ = {
      startPlay(seed = 101) {
        waterUI?.close()
        run = new Run(seed)
        impact = -1
        state('playing')
        $('score').textContent = km(0)
        $('speed').textContent = String(Math.round(run.speed * 3.6))
        return run
      },
      getRun: () => run,
      applyWater(patch) {
        Object.assign(waterConfig, patch)
        view.applyConfig(waterConfig)
      },
      setMode(modeId, overrides = {}) {
        waterUI.applyMode(modeId)
        if (Object.keys(overrides).length) {
          Object.assign(waterConfig, overrides)
          view.applyConfig(waterConfig)
        }
      },
      stepFrame(dt, steer = 0, gas = false, customSpeed = null) {
        let rem = dt
        while (rem > 0) {
          const step = Math.min(rem, 1 / 120)
          rem -= step
          run.tick(step, steer, gas, customSpeed)
        }
        run.consumeSplashes()
        $('score').textContent = km(run.distance)
        $('speed').textContent = String(Math.round(run.speed * 3.6))
        view.draw(run, dt, -1)
      },
    }
    return
  }

  function frame(now) {
    const elapsed = Math.max(0, (now - last) / 1000)
    last = now
    const staticState = mode === 'paused' || mode === 'over'
    const livePreview = staticState && waterUI?.isOpen()
    if (document.hidden || (staticState && !livePreview && !forceRedraw && mode === previousMode)) {
      return requestAnimationFrame(frame)
    }
    previousMode = mode
    forceRedraw = false
    if (mode === 'menu' || mode === 'playing') view.adapt(elapsed)
    const dt = Math.min(0.1, elapsed)

    if (mode === 'playing') {
      const left = keys.has('KeyA') || keys.has('ArrowLeft')
      const right = keys.has('KeyD') || keys.has('ArrowRight')
      const steer = left || right ? Number(right) - Number(left) : pointer?.steer || 0
      const gas = keys.has('KeyW') || keys.has('ArrowUp') || rightDown || touchBoost.size > 0
      let remaining = dt
      while (remaining > 0) {
        const step = Math.min(remaining, 1 / 90)
        remaining -= step
        if (run.tick(step, steer, gas)) {
          impact = 0
          state('crash')
          sound.crash()
          break
        }
      }
      const splashes = run.consumeSplashes()
      if (splashes) {
        for (const sp of splashes) sound.meteorSplash(sp.prox)
      }
      const score = km(run.distance), speed = String(Math.round(run.speed * 3.6))
      if ($('score').textContent !== score) $('score').textContent = score
      if ($('speed').textContent !== speed) $('speed').textContent = speed
      sound.update(run.speed, Math.abs(steer), mode === 'playing')
    } else if (mode === 'menu') {
      run.tickDemo(dt)
      run.consumeSplashes()
    } else if (mode === 'crash') {
      run.updateMeteors(dt)
      impact += dt
      if (impact > 0.92) state('over')
    }
    const drawDt = staticState ? (livePreview ? dt : 0) : dt
    view.draw(run, drawDt, impact)
    requestAnimationFrame(frame)
  }
  requestAnimationFrame(frame)
}

boot().catch(err => {
  console.error(err)
  $('error').hidden = false
})
