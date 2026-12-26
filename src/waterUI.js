import { WATER_MODES, SETTING_GROUPS, QUALITY_PRESETS, createConfigFromMode, saveWaterConfig } from './waterConfig.js'

export function initWaterUI(config, onChange, onSoundClick) {
  const panel = document.getElementById('waterPanel')
  const modeBar = document.getElementById('modeBar')
  const tabsEl = document.getElementById('waterTabs')
  const bodyEl = document.getElementById('waterBody')
  const modeBadge = document.getElementById('activeModeName')
  let activeTab = 'modes'

  const sliderRefs = new Map()
  let alignCheckbox = null
  let autoScaleCheckbox = null
  const styleButtons = new Map()
  const qualityButtons = new Map()
  let resSlider = null
  let resOutput = null
  let qualityHint = null
  let pixelBadge = null

  function emit(save = true) {
    if (save) saveWaterConfig(config)
    syncUI()
    onChange(config)
  }

  function applyMode(modeId) {
    const next = createConfigFromMode(modeId, {
      quality: config.quality,
      resolutionScale: config.resolutionScale,
      autoScale: config.autoScale,
      cameraAlign: config.cameraAlign,
      hullTilt: config.hullTilt,
      obstacleStyle: config.obstacleStyle || 'auto',
    })
    Object.assign(config, next)
    emit(true)
  }

  function randomize() {
    const rand = (a, b) => a + Math.random() * (b - a)
    const pick = WATER_MODES[Math.floor(Math.random() * WATER_MODES.length)]
    const next = createConfigFromMode(pick.id, {
      quality: config.quality,
      resolutionScale: config.resolutionScale,
      autoScale: config.autoScale,
      cameraAlign: config.cameraAlign,
      hullTilt: config.hullTilt,
      obstacleStyle: config.obstacleStyle || 'auto',
    })
    next.waveHeight = Number(rand(0.35, 1.85).toFixed(2))
    next.choppiness = Number(rand(0.4, 1.65).toFixed(2))
    next.waveSpeed = Number(rand(0.6, 1.55).toFixed(2))
    next.windStrength = Number(rand(0.3, 1.75).toFixed(2))
    next.windDirection = Math.round(rand(0, 360))
    next.sunElevation = Math.round(rand(14, 68))
    next.sunAzimuth = Math.round(rand(0, 360))
    next.sunGlint = Number(rand(0.85, 2.05).toFixed(2))
    next.reflectionStrength = Number(rand(0.85, 1.55).toFixed(2))
    next.clarity = Number(rand(0.55, 1.75).toFixed(2))
    next.sssIntensity = Number(rand(0.7, 1.65).toFixed(2))
    next.foamAmount = Number(rand(0.75, 1.65).toFixed(2))
    next.caustics = Number(rand(0.4, 1.65).toFixed(2))
    Object.assign(config, next)
    emit(true)
  }

  modeBar.innerHTML = ''
  const pillButtons = new Map()
  for (const m of WATER_MODES) {
    const btn = document.createElement('button')
    btn.type = 'button'
    btn.className = 'mode-pill'
    btn.dataset.mode = m.id
    btn.title = `${m.name} — ${m.tagline}`
    btn.innerHTML = `<span class="swatch" style="background:linear-gradient(135deg,${m.swatch[0]},${m.swatch[1]} 55%,${m.swatch[2]})"></span><span>${m.shortName || m.name}</span>`
    btn.addEventListener('click', () => {
      applyMode(m.id)
      onSoundClick?.()
      btn.blur()
    })
    modeBar.appendChild(btn)
    pillButtons.set(m.id, btn)
  }

  const tabs = [
    { id: 'modes', label: 'Modes' },
    { id: 'waves', label: 'Waves' },
    { id: 'optics', label: 'Optics' },
    { id: 'interaction', label: 'Feel' },
    { id: 'graphics', label: 'Graphics' },
  ]
  tabsEl.innerHTML = ''
  const tabButtons = new Map()
  for (const tab of tabs) {
    const btn = document.createElement('button')
    btn.type = 'button'
    btn.className = 'studio-tab'
    btn.textContent = tab.label
    btn.dataset.tab = tab.id
    btn.addEventListener('click', () => {
      activeTab = tab.id
      renderTab()
      onSoundClick?.()
    })
    tabsEl.appendChild(btn)
    tabButtons.set(tab.id, btn)
  }

  const cardButtons = new Map()

  function renderTab() {
    for (const [id, btn] of tabButtons) btn.classList.toggle('active', id === activeTab)
    bodyEl.innerHTML = ''
    sliderRefs.clear()
    cardButtons.clear()
    styleButtons.clear()
    qualityButtons.clear()
    alignCheckbox = null
    autoScaleCheckbox = null
    resSlider = null
    resOutput = null
    qualityHint = null
    pixelBadge = null

    if (activeTab === 'modes') {
      const grid = document.createElement('div')
      grid.className = 'mode-grid'
      for (const m of WATER_MODES) {
        const card = document.createElement('button')
        card.type = 'button'
        card.className = 'mode-card'
        card.dataset.mode = m.id
        card.innerHTML = `
          <span class="card-swatch" style="background:linear-gradient(135deg,${m.swatch[0]} 0%,${m.swatch[1]} 56%,${m.swatch[2]} 100%)"></span>
          <span class="card-meta">
            <strong>${m.name}</strong>
            <small>${m.tagline}</small>
          </span>`
        card.addEventListener('click', () => {
          applyMode(m.id)
          onSoundClick?.()
        })
        grid.appendChild(card)
        cardButtons.set(m.id, card)
      }
      bodyEl.appendChild(grid)
    } else if (activeTab === 'graphics') {
      const qRow = document.createElement('div')
      qRow.className = 'slider-row'
      qRow.style.marginBottom = '10px'
      qRow.innerHTML = `
        <div class="slider-head"><label>Graphics Quality</label><output id="out_quality"></output></div>
        <div class="seg-group quad">
          <button type="button" class="seg-btn" data-q="low">Low</button>
          <button type="button" class="seg-btn" data-q="medium">Medium</button>
          <button type="button" class="seg-btn" data-q="high">High</button>
          <button type="button" class="seg-btn" data-q="ultra">Ultra</button>
        </div>
        <small id="qualityHint" class="gfx-hint"></small>`
      qualityHint = qRow.querySelector('#qualityHint')
      for (const btn of qRow.querySelectorAll('.seg-btn')) {
        qualityButtons.set(btn.dataset.q, btn)
        btn.addEventListener('click', () => {
          const q = btn.dataset.q
          config.quality = q
          config.autoScale = q === 'low' || q === 'medium'
          emit(true)
          onSoundClick?.()
        })
      }
      bodyEl.appendChild(qRow)

      const resRow = document.createElement('div')
      resRow.className = 'slider-row'
      resRow.style.marginBottom = '10px'
      const curScale = Math.round((config.resolutionScale ?? 1.0) * 100)
      resRow.innerHTML = `
        <div class="slider-head">
          <label for="sl_resolutionScale">Resolution Scale</label>
          <output id="out_resolutionScale">${curScale}%</output>
        </div>
        <input type="range" id="sl_resolutionScale" min="0.5" max="1.5" step="0.05" value="${config.resolutionScale ?? 1.0}">
        <small id="pixelBadge" class="gfx-hint"></small>`
      resSlider = resRow.querySelector('input')
      resOutput = resRow.querySelector('output')
      pixelBadge = resRow.querySelector('#pixelBadge')
      resSlider.addEventListener('input', () => {
        config.resolutionScale = Number(resSlider.value)
        emit(true)
      })
      bodyEl.appendChild(resRow)

      const autoRow = document.createElement('label')
      autoRow.className = 'toggle-row'
      autoRow.innerHTML = `
        <span class="toggle-text">
          <strong>Adaptive FPS Guard</strong>
          <small>Auto-adjusts resolution if FPS drops (off for locked High/Ultra)</small>
        </span>
        <span class="switch">
          <input type="checkbox" id="autoScaleToggle">
          <span class="switch-track"></span>
        </span>`
      autoScaleCheckbox = autoRow.querySelector('input')
      autoScaleCheckbox.checked = !!config.autoScale
      autoScaleCheckbox.addEventListener('change', () => {
        config.autoScale = autoScaleCheckbox.checked
        emit(true)
        onSoundClick?.()
      })
      bodyEl.appendChild(autoRow)
    } else {
      const group = SETTING_GROUPS.find(g => g.id === activeTab)
      if (!group) return

      if (group.id === 'interaction') {
        const toggleRow = document.createElement('label')
        toggleRow.className = 'toggle-row'
        toggleRow.innerHTML = `
          <span class="toggle-text">
            <strong>Boat-Aligned Camera</strong>
            <small>Camera smoothly rotates with boat heading</small>
          </span>
          <span class="switch">
            <input type="checkbox" id="camAlignToggle">
            <span class="switch-track"></span>
          </span>`
        alignCheckbox = toggleRow.querySelector('input')
        alignCheckbox.checked = !!config.cameraAlign
        alignCheckbox.addEventListener('change', () => {
          config.cameraAlign = alignCheckbox.checked
          emit(true)
          onSoundClick?.()
        })
        bodyEl.appendChild(toggleRow)

        const styleRow = document.createElement('div')
        styleRow.className = 'slider-row'
        styleRow.style.marginBottom = '10px'
        styleRow.innerHTML = `
          <div class="slider-head"><label>Island Style</label><output id="out_islandStyle"></output></div>
          <div class="seg-group">
            <button type="button" class="seg-btn" data-style="auto">Auto</button>
            <button type="button" class="seg-btn" data-style="rock">Rock &amp; Grass</button>
            <button type="button" class="seg-btn" data-style="ice">Glacial Ice</button>
          </div>`
        for (const btn of styleRow.querySelectorAll('.seg-btn')) {
          styleButtons.set(btn.dataset.style, btn)
          btn.addEventListener('click', () => {
            config.obstacleStyle = btn.dataset.style
            emit(true)
            onSoundClick?.()
          })
        }
        bodyEl.appendChild(styleRow)
      }

      const list = document.createElement('div')
      list.className = 'slider-list'
      for (const ctrl of group.controls) {
        const row = document.createElement('div')
        row.className = 'slider-row'
        const val = config[ctrl.key]
        row.innerHTML = `
          <div class="slider-head">
            <label for="sl_${ctrl.key}">${ctrl.label}</label>
            <output id="out_${ctrl.key}">${ctrl.fmt(val)}</output>
          </div>
          <input type="range" id="sl_${ctrl.key}" min="${ctrl.min}" max="${ctrl.max}" step="${ctrl.step}" value="${val}">`
        const input = row.querySelector('input')
        const out = row.querySelector('output')
        input.addEventListener('input', () => {
          const num = Number(input.value)
          config[ctrl.key] = num
          out.textContent = ctrl.fmt(num)
          emit(true)
        })
        sliderRefs.set(ctrl.key, { input, out, fmt: ctrl.fmt })
        list.appendChild(row)
      }
      bodyEl.appendChild(list)
    }
    syncUI()
  }

  function syncUI() {
    const active = WATER_MODES.find(m => m.id === config.mode) || WATER_MODES[0]
    if (modeBadge) modeBadge.textContent = active.name
    for (const [id, btn] of pillButtons) btn.classList.toggle('active', id === config.mode)
    for (const [id, card] of cardButtons) card.classList.toggle('active', id === config.mode)
    for (const [key, ref] of sliderRefs) {
      const val = config[key]
      if (Number(ref.input.value) !== val) ref.input.value = val
      ref.out.textContent = ref.fmt(val)
    }
    if (alignCheckbox) alignCheckbox.checked = !!config.cameraAlign
    if (autoScaleCheckbox) autoScaleCheckbox.checked = !!config.autoScale
    const curQ = QUALITY_PRESETS[config.quality] ? config.quality : 'medium'
    for (const [q, btn] of qualityButtons) btn.classList.toggle('active', q === curQ)
    const qOut = document.getElementById('out_quality')
    if (qOut) qOut.textContent = QUALITY_PRESETS[curQ].label
    if (qualityHint) qualityHint.textContent = QUALITY_PRESETS[curQ].summary
    if (resSlider && resOutput) {
      const sc = config.resolutionScale ?? 1.0
      if (Number(resSlider.value) !== sc) resSlider.value = sc
      resOutput.textContent = Math.round(sc * 100) + '%'
    }
    if (pixelBadge) {
      const canvas = document.getElementById('ocean')
      pixelBadge.textContent = canvas ? `Active render target: ${canvas.width} × ${canvas.height} px` : ''
    }
    const curStyle = config.obstacleStyle || 'auto'
    for (const [s, btn] of styleButtons) btn.classList.toggle('active', s === curStyle)
    const styleOut = document.getElementById('out_islandStyle')
    if (styleOut) {
      styleOut.textContent = curStyle === 'auto'
        ? (active.islandBiome === 'ice' ? 'Auto (Ice)' : 'Auto (Rock)')
        : (curStyle === 'rock' ? 'Rock & Grass' : 'Glacial Ice')
    }
  }

  function open(tab) {
    if (tab && tabs.some(t => t.id === tab)) {
      activeTab = tab
      renderTab()
    }
    panel.classList.add('open')
    panel.setAttribute('aria-hidden', 'false')
    document.body.classList.add('water-open')
  }

  function close() {
    panel.classList.remove('open')
    panel.setAttribute('aria-hidden', 'true')
    document.body.classList.remove('water-open')
  }

  function toggle(tab) {
    if (panel.classList.contains('open')) close()
    else open(tab)
  }

  document.getElementById('closeWater').addEventListener('click', () => {
    close()
    onSoundClick?.()
  })
  document.getElementById('resetWater').addEventListener('click', () => {
    applyMode(config.mode)
    onSoundClick?.()
  })
  document.getElementById('randomWater').addEventListener('click', () => {
    randomize()
    onSoundClick?.()
  })

  renderTab()
  return {
    open,
    close,
    toggle,
    isOpen: () => panel.classList.contains('open'),
    applyMode,
    syncUI,
  }
}
