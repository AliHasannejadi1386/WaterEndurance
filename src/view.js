import * as T from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { R, clamp, approach } from './run.js'
import { ocean, seaTexture, MAX_DYN_LIGHTS } from './water.js'
import { Sea } from './waves.js'
import { GravityWake } from './gravity.js'
import { makeReflection } from './mirror.js'
import { Buoyancy } from './buoyancy.js'
import { Ice } from './ice.js'
import { Wake } from './wake.js'
import { Beacons } from './beacons.js'
import { Meteors } from './meteors.js'
import {
  createConfigFromMode,
  getQualityProfile,
  resolveIslandBiome,
  sunDirectionFromAngles,
} from './waterConfig.js'

const e = new T.Vector3(), n = e.clone(), m = new T.Matrix4(), forward = e.clone(), left = e.clone()
const camForward = new T.Vector3(), camRight = new T.Vector3()
const visualHeadingWorld = new T.Vector3(), visualRightWorld = new T.Vector3()
const modelRotation = new T.Euler()
const boatLightPos = new T.Vector3()

function makeNavGlowTex(innerRgba, midRgba, outerRgba) {
  const size = 64
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = size
  const ctx = canvas.getContext('2d')
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2)
  g.addColorStop(0.0, innerRgba)
  g.addColorStop(0.28, midRgba)
  g.addColorStop(1.0, outerRgba)
  ctx.fillStyle = g
  ctx.fillRect(0, 0, size, size)
  const tex = new T.CanvasTexture(canvas)
  tex.needsUpdate = true
  return tex
}

// Authentic maritime speedboat navigation & visibility lights mounted directly on the hull:
// - Twin warm-white bow running lamps (crisp readability in daylight, storm & night!)
// - Port (left, +X) red & Starboard (right, -X) emerald-green navigation lamps
// - Crisp white stern mast marker light
function createBoatLights() {
  const group = new T.Group()
  const whiteTex = makeNavGlowTex('rgba(255,253,238,1)', 'rgba(255,232,175,0.68)', 'rgba(255,205,120,0)')
  const redTex = makeNavGlowTex('rgba(255,235,230,1)', 'rgba(255,70,45,0.78)', 'rgba(255,20,10,0)')
  const greenTex = makeNavGlowTex('rgba(235,255,242,1)', 'rgba(42,245,132,0.78)', 'rgba(10,195,88,0)')

  const bulbGeo = new T.SphereGeometry(0.18, 10, 8)
  const sprites = []

  function addLamp(x, y, z, bulbHex, tex, baseScale, tintHex) {
    const bulb = new T.Mesh(bulbGeo, new T.MeshBasicMaterial({ color: bulbHex }))
    bulb.position.set(x, y, z)
    group.add(bulb)

    const sp = new T.Sprite(new T.SpriteMaterial({
      map: tex,
      color: tintHex,
      transparent: true,
      blending: T.AdditiveBlending,
      depthWrite: false,
    }))
    sp.position.set(x, y + 0.14, z)
    sp.scale.set(baseScale, baseScale, 1)
    sp.userData.baseScale = baseScale
    sp.renderOrder = 5
    group.add(sp)
    sprites.push(sp)
  }

  // Millimeter-matched to boat.glb bounds (x:±1.30, y:-0.75..1.78, z:-4.69..4.31)
  // Twin warm-white bow headlights on prow deck
  addLamp(0.42, 1.38, 3.45, 0xfffce4, whiteTex, 2.35, 0xffe8a8)
  addLamp(-0.42, 1.38, 3.45, 0xfffce4, whiteTex, 2.35, 0xffe8a8)
  // Port (+X left) red & Starboard (-X right) emerald-green maritime nav lights on outer rails
  addLamp(1.18, 1.34, 1.05, 0xff4028, redTex, 2.45, 0xff4228)
  addLamp(-1.18, 1.34, 1.05, 0x28ff8c, greenTex, 2.45, 0x24ff88)
  // Overhead cabin/stern mast white visibility light
  addLamp(0.0, 1.92, -0.75, 0xffffff, whiteTex, 2.25, 0xfff2cc)

  return { group, sprites }
}

function makeSkyEnv(renderer, config) {
  const pmrem = new T.PMREMGenerator(renderer)
  pmrem.compileEquirectangularShader()
  const envScene = new T.Scene()
  const skyUniforms = {
    zenith: { value: new T.Color() },
    horizon: { value: new T.Color() },
    ground: { value: new T.Color() },
    sunDir: { value: new T.Vector3(0, 1, 0) },
    sunColor: { value: new T.Color() },
  }
  const dome = new T.Mesh(
    new T.SphereGeometry(10, 20, 14),
    new T.ShaderMaterial({
      side: T.BackSide,
      uniforms: skyUniforms,
      vertexShader: /*glsl*/`
        varying vec3 dir;
        void main(){
          dir=normalize(position);
          gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
        }`,
      fragmentShader: /*glsl*/`
        uniform vec3 zenith,horizon,ground,sunDir,sunColor;
        varying vec3 dir;
        void main(){
          vec3 d=normalize(dir);
          float h=d.y;
          vec3 col=h>=0.?mix(horizon,zenith,pow(h,.6)):mix(horizon,ground,pow(-h,.5));
          float sun=max(0.,dot(d,sunDir));
          col+=sunColor*(.45*pow(sun,8.)+3.2*pow(sun,64.));
          gl_FragColor=vec4(col,1.);
        }`,
    })
  )
  envScene.add(dome)
  let currentRT = null
  function update(cfg) {
    skyUniforms.zenith.value.setRGB(...cfg.skyZenith)
    skyUniforms.horizon.value.setRGB(...cfg.skyHorizon)
    skyUniforms.ground.value.setRGB(...cfg.ambientGround)
    skyUniforms.sunColor.value.setRGB(...cfg.sunColor)
    const sd = sunDirectionFromAngles(cfg.sunElevation, cfg.sunAzimuth)
    skyUniforms.sunDir.value.set(sd[0], sd[1], sd[2]).normalize()
    const next = pmrem.fromScene(envScene, 0.03)
    if (currentRT) currentRT.dispose()
    currentRT = next
    return next.texture
  }
  const initial = update(config)
  return { texture: initial, update }
}

export async function makeView(canvas, mobile, initialConfig) {
  const config = initialConfig ? { ...initialConfig } : createConfigFromMode('daylight')
  let profile = getQualityProfile(config.quality, mobile)

  // Disable heavy 4x MSAA & unused stencil buffer on mobile for silky high FPS
  const renderer = new T.WebGLRenderer({ canvas, alpha: true, antialias: !mobile, stencil: false, powerPreference: 'high-performance' })
  renderer.toneMapping = T.ACESFilmicToneMapping
  renderer.toneMappingExposure = config.exposure
  renderer.outputColorSpace = T.SRGBColorSpace

  const [gltf, tex] = await Promise.all([
    new GLTFLoader().loadAsync('./models/boat.glb'),
    new T.TextureLoader().loadAsync('./art/swell.png'),
  ])
  tex.wrapS = tex.wrapT = T.RepeatWrapping

  const scene = new T.Scene()
  const camera = new T.PerspectiveCamera(36, 1, 1, 400)
  const skyEnv = makeSkyEnv(renderer, config)
  scene.environment = skyEnv.texture

  const waterPass = new T.Scene()
  const field = new T.WebGLRenderTarget(1, 1, { depthBuffer: false, stencilBuffer: false })
  const toView = new T.Matrix3(), toGlobe = new T.Matrix3(), orientation = new T.Matrix3()
  const tilt = new T.Quaternion(), zAxis = new T.Vector3(0, 0, 1)
  const lead = new T.Vector3(0, 0, 1), point = new T.Vector3()
  let sea = new Sea(profile.fftSize)
  const buoyancy = new Buoyancy()
  let displacement = seaTexture(sea.geometry, sea.n, false)
  let seaNormal = seaTexture(sea.normal, sea.n, profile.seaMips)

  const dynLightPos = Array.from({ length: MAX_DYN_LIGHTS }, () => new T.Vector4(0, 0, 100, 10))
  const dynLightCol = Array.from({ length: MAX_DYN_LIGHTS }, () => new T.Vector4(0, 0, 0, 0))
  const boatLightRec = { x: 0, y: 0, z: 0, radius: 6.2, r: 1.0, g: 0.88, b: 0.65, intensity: 0, priority: 0.35 }

  const uniforms = {
    displacement: { value: displacement },
    seaNormal: { value: seaNormal },
    swell: { value: tex },
    interaction: { value: field.texture },
    texel: { value: new T.Vector2() },
    toView: { value: toView },
    toGlobe: { value: toGlobe },
    right: { value: e },
    forward: { value: forward },
    t: { value: 0 },
    slip: { value: 0 },
    boost: { value: 0 },
    boat: { value: n },
    boatHeave: { value: 0 },
    distanceRun: { value: 0 },
    pixel: { value: 1 },
    size: { value: 1 },
    impact: { value: -1 },
    waterDetail: { value: profile.detailLevel },
    // Photographic water, lighting & biome uniforms
    sunDir: { value: new T.Vector3(-0.45, 0.72, 0.52).normalize() },
    sunColor: { value: new T.Vector3(1, 0.96, 0.89) },
    deepColor: { value: new T.Vector3(0.008, 0.058, 0.145) },
    shallowColor: { value: new T.Vector3(0.042, 0.36, 0.48) },
    sssColor: { value: new T.Vector3(0.045, 0.44, 0.52) },
    absorption: { value: new T.Vector3(0.46, 0.115, 0.052) },
    skyZenith: { value: new T.Vector3(0.055, 0.21, 0.52) },
    skyHorizon: { value: new T.Vector3(0.44, 0.70, 0.90) },
    foamColor: { value: new T.Vector3(0.95, 0.98, 1.0) },
    grassTint: { value: new T.Vector3(0.11, 0.30, 0.065) },
    rockTint: { value: new T.Vector3(0.34, 0.33, 0.31) },
    islandBiome: { value: 0.0 },
    windVec: { value: new T.Vector2(0.53, 0.85) },
    windStrength: { value: 1.15 },
    swellScale: { value: 1.0 },
    sunGlint: { value: 1.65 },
    reflectionStrength: { value: 1.18 },
    surfaceRoughness: { value: 0.42 },
    clarity: { value: 1.05 },
    sssIntensity: { value: 1.12 },
    interactionStrength: { value: 1.28 },
    foamAmount: { value: 1.12 },
    causticsIntensity: { value: 0.95 },
    sprayAmount: { value: 1.18 },
    exposure: { value: 1.10 },
    dynLightCount: { value: 0 },
    dynLightPos: { value: dynLightPos },
    dynLightCol: { value: dynLightCol },
  }

  const gravityWake = new GravityWake(renderer, uniforms, mobile)
  gravityWake.setQuality(profile.wakeSize, profile.wakeSteps)
  const oceanMesh = ocean(uniforms, profile.oceanSegs, gravityWake.defines)
  let currentOceanSegs = profile.oceanSegs
  let currentSeaMips = profile.seaMips
  scene.add(oceanMesh)

  const wake = new Wake(scene, waterPass, uniforms, mobile)
  const ice = new Ice(scene, waterPass, uniforms)
  const beacons = new Beacons(scene, waterPass, uniforms)
  const meteors = new Meteors(scene, waterPass, uniforms, mobile)

  const boat = new T.Group()
  const model = gltf.scene
  model.traverse(obj => {
    if (obj.isMesh && obj.material) {
      const mat = obj.material
      if (mat.isMeshStandardMaterial) {
        mat.envMapIntensity = 1.18
        mat.roughness = Math.min(mat.roughness ?? 0.45, 0.36)
        mat.metalness = Math.max(mat.metalness ?? 0.05, 0.08)
        mat.needsUpdate = true
      }
    }
  })
  const boatLights = createBoatLights()
  model.add(boatLights.group)
  boat.add(model)
  scene.add(boat)

  const reflection = makeReflection(
    mobile,
    [ice.bergs, boat, beacons.reflectorMeshes, meteors.reflectorMeshes],
    uniforms
  )
  reflection.setSize(profile.mirrorSize)
  uniforms.mirror = { value: reflection.texture }
  uniforms.resolution = { value: 1 }

  const sun = new T.DirectionalLight(0xfff6e5, 3.1)
  const fill = new T.DirectionalLight(0x88d4ff, 1.15)
  const hemi = new T.HemisphereLight(0xd8f1ff, 0x1b4566, 1.45)
  scene.add(sun, fill, hemi)

  const parent = canvas.parentElement
  let prevDemo = -1
  let size = 0, base = 0, quality = 1, demo = 1, clock = 0, waveClock = 0
  let avg = 0, samples = 0, sinceResize = 0, frameIndex = 0, lastSeaUpdate = -1
  let camAngle = 0, turnTilt = 0, trackedRun = null, lastEnvSig = ''
  let lastQualitySig = ''

  function applyQuality(nextProfile) {
    profile = nextProfile
    uniforms.waterDetail.value = profile.detailLevel
    if (profile.oceanSegs !== currentOceanSegs) {
      currentOceanSegs = profile.oceanSegs
      oceanMesh.geometry.dispose()
      oceanMesh.geometry = new T.PlaneGeometry(Math.PI, Math.PI, currentOceanSegs, currentOceanSegs)
    }
    if (profile.fftSize !== sea.n || profile.seaMips !== currentSeaMips) {
      currentSeaMips = profile.seaMips
      sea = new Sea(profile.fftSize)
      sea.setParams(config)
      sea.update(waveClock)
      displacement.dispose()
      seaNormal.dispose()
      displacement = seaTexture(sea.geometry, sea.n, false)
      seaNormal = seaTexture(sea.normal, sea.n, currentSeaMips)
      uniforms.displacement.value = displacement
      uniforms.seaNormal.value = seaNormal
      lastSeaUpdate = -1
    }
    gravityWake.setQuality(profile.wakeSize, profile.wakeSteps)
    reflection.setSize(profile.mirrorSize)
    quality = 1
    resize()
  }

  function applyConfig(next) {
    Object.assign(config, next)
    const sd = sunDirectionFromAngles(config.sunElevation, config.sunAzimuth)
    uniforms.sunDir.value.set(sd[0], sd[1], sd[2]).normalize()
    uniforms.sunColor.value.set(...config.sunColor)
    uniforms.deepColor.value.set(...config.deepColor)
    uniforms.shallowColor.value.set(...config.shallowColor)
    uniforms.sssColor.value.set(...config.sssColor)
    uniforms.absorption.value.set(...config.absorption)
    uniforms.skyZenith.value.set(...config.skyZenith)
    uniforms.skyHorizon.value.set(...config.skyHorizon)
    uniforms.foamColor.value.set(...config.foamColor)
    uniforms.grassTint.value.set(...(config.grassTint || [0.11, 0.30, 0.065]))
    uniforms.rockTint.value.set(...(config.rockTint || [0.34, 0.33, 0.31]))
    uniforms.islandBiome.value = resolveIslandBiome(config)

    const wRad = config.windDirection * Math.PI / 180
    uniforms.windVec.value.set(Math.sin(wRad), Math.cos(wRad))
    uniforms.windStrength.value = config.windStrength
    uniforms.swellScale.value = config.swellScale
    uniforms.sunGlint.value = config.sunGlint
    uniforms.reflectionStrength.value = config.reflectionStrength
    uniforms.surfaceRoughness.value = config.roughness
    uniforms.clarity.value = config.clarity
    uniforms.sssIntensity.value = config.sssIntensity
    uniforms.interactionStrength.value = config.interactionStrength
    uniforms.foamAmount.value = config.foamAmount
    uniforms.causticsIntensity.value = config.caustics
    uniforms.sprayAmount.value = config.sprayAmount
    uniforms.exposure.value = config.exposure
    renderer.toneMappingExposure = config.exposure

    sun.position.set(sd[0] * 14, sd[1] * 14, sd[2] * 14)
    sun.color.setRGB(...config.sunColor)
    sun.intensity = 2.6 + 0.55 * config.exposure
    fill.position.set(-sd[0] * 8 + 3, -sd[1] * 4 + 4, 6)
    fill.color.setRGB(...config.skyHorizon)
    fill.intensity = 0.72 + 0.45 * config.reflectionStrength
    hemi.color.setRGB(...config.skyHorizon)
    hemi.groundColor.setRGB(...config.ambientGround)
    hemi.intensity = 1.05 + 0.35 * config.exposure

    const qSig = `${config.quality || 'medium'}|${config.resolutionScale ?? 1.0}|${!!config.autoScale}`
    if (qSig !== lastQualitySig) {
      lastQualitySig = qSig
      applyQuality(getQualityProfile(config.quality, mobile))
    }

    sea.setParams(config)

    document.body.style.background = `radial-gradient(ellipse at 60% 42%, ${config.bgInner}, ${config.bgMid} 52%, ${config.bgOuter} 88%)`
    parent.style.background = `radial-gradient(closest-side, ${config.haloColor} 58%, rgba(25, 78, 120, 0.04) 76%, transparent 100%)`

    const envSig = `${config.mode}|${Math.round(config.sunElevation / 3)}|${Math.round(config.sunAzimuth / 6)}`
    if (envSig !== lastEnvSig) {
      lastEnvSig = envSig
      scene.environment = skyEnv.update(config)
    }
  }

  function resize() {
    prevDemo = -1
    const w = innerWidth, h = innerHeight
    size = Math.min(h * 1.14, w * 1.06)
    parent.style.width = parent.style.height = size + 'px'
    const resScale = clamp(config.resolutionScale ?? 1.0, 0.5, 1.5)
    const dpr = Math.min(devicePixelRatio || 1, profile.dprMax)
    const mult = profile.renderMult ?? 1.0
    const cap = config.quality === 'ultra' && resScale > 1.0 ? Math.min(3840, Math.round(profile.maxPixels * resScale)) : profile.maxPixels
    base = clamp(size * dpr * mult * resScale, 320, cap)
    resolution()
  }

  function resolution() {
    const pixels = Math.round(base * (config.autoScale ? quality : 1))
    renderer.setSize(pixels, pixels, false)
    uniforms.pixel.value = pixels / 81
    uniforms.resolution.value = pixels
    const fieldSize = T.MathUtils.clamp(
      Math.round(pixels * profile.fieldRatio),
      profile.fieldMin,
      profile.fieldMax
    )
    field.setSize(fieldSize, fieldSize)
    uniforms.texel.value.set(1 / fieldSize, 1 / fieldSize)
    sinceResize = samples = avg = 0
  }

  function adapt(dt) {
    if (!config.autoScale || document.hidden || dt > 0.35) return
    sinceResize += dt
    if (sinceResize < 1.0) return
    avg += dt
    if (++samples < 26) return
    const ms = avg * 1000 / samples
    samples = avg = 0
    const floor = clamp((mobile ? 420 : 560) / base, 0.55, 1)
    if (ms > 19.5 && quality > floor) {
      quality = Math.max(floor, quality * 0.86)
      resolution()
    } else if (ms < 15.8 && quality < 1 && sinceResize > 5) {
      quality = Math.min(1, quality + 0.06)
      resolution()
    }
  }

  applyConfig(config)
  window.addEventListener('resize', resize)
  window.addEventListener('safeareachange', resize)

  const combinedLights = []

  function draw(game, dt, impact) {
    const freshRun = game !== trackedRun
    if (freshRun) {
      trackedRun = game
      camAngle = game.demo ? 0 : game.bearing
      turnTilt = 0
    }

    demo = approach(demo, game.demo ? 1 : 0, 7, dt)
    if (Math.abs(demo - Number(game.demo)) < 0.001) demo = Number(game.demo)
    clock += dt
    waveClock += dt * config.waveSpeed

    const t = clock, boost = game.boost
    frameIndex++
    const seaDue = profile.seaInterval <= 0 || sea.dirty || lastSeaUpdate < 0 || (waveClock - lastSeaUpdate) >= profile.seaInterval
    if (seaDue && sea.update(waveClock)) {
      lastSeaUpdate = waveClock
      displacement.needsUpdate = seaNormal.needsUpdate = true
    }
    uniforms.boost.value = boost
    uniforms.t.value = t
    uniforms.impact.value = impact

    const alignActive = config.cameraAlign && !game.demo
    if (alignActive) {
      camAngle = dt > 0 ? approach(camAngle, game.bearing, 14.5, dt) : game.bearing
    } else {
      camAngle = dt > 0 ? approach(camAngle, 0, 8, dt) : 0
    }

    const gaze = (alignActive ? 0.21 : 0.17) * (1 - demo)
    if (alignActive) {
      const steerSway = clamp(game.turn * 0.022, -0.05, 0.05) * (1 - demo)
      lead.x = dt > 0 ? approach(lead.x, steerSway, 5.6, dt) : steerSway
      lead.y = dt > 0 ? approach(lead.y, gaze, 5.8, dt) : gaze
    } else {
      lead.x = dt > 0 ? approach(lead.x, Math.sin(game.bearing) * gaze, 5.7, dt) : Math.sin(game.bearing) * gaze
      lead.y = dt > 0 ? approach(lead.y, Math.cos(game.bearing) * gaze, 5.7, dt) : Math.cos(game.bearing) * gaze
    }

    point.copy(lead)
    if (impact >= 0 && impact < 0.42) {
      point.x += Math.cos(impact * 63) * (0.42 - impact) * 0.068
      point.y += Math.sin(impact * 51) * (0.42 - impact) * 0.056
    }
    if (game.meteorShake > 0.01 && !game.demo) {
      const sh = game.meteorShake * 0.018
      point.x += Math.cos(t * 54) * sh
      point.y += Math.sin(t * 47) * sh
    }
    tilt.setFromUnitVectors(point.normalize(), zAxis)

    const ca = Math.cos(camAngle), sa = Math.sin(camAngle)
    camForward.copy(game.north).multiplyScalar(ca).addScaledVector(game.east, sa)
    camRight.copy(game.east).multiplyScalar(ca).addScaledVector(game.north, -sa)
    orientation.setFromMatrix4(m.makeBasis(camRight, camForward, game.n)).transpose()
    toView.setFromMatrix4(m.makeRotationFromQuaternion(tilt)).multiply(orientation)
    toGlobe.copy(toView).transpose()

    const aspect = innerWidth / innerHeight
    const menuX = aspect < 1 ? 50 : clamp(50 + 32 / aspect, 65, 71)
    const radius = aspect < 1 ? 0.33 : Math.min(0.372, aspect * 0.218)
    const fit = T.MathUtils.lerp(0.379, radius, demo)
    if (prevDemo !== demo) {
      parent.style.left = 50 + (menuX - 50) * demo + '%'
      parent.style.top = 50 + (aspect < 1 ? -15 : 0) * demo + '%'
      prevDemo = demo
    }
    camera.position.z = R * Math.sqrt(1 + 1 / (2 * fit * Math.tan(Math.PI / 10)) ** 2)
    const scale = T.MathUtils.lerp(mobile ? 1.13 : 1.04, 2.04, demo)

    // Crisp, planted hull visual turn angle (reduced excessive sideways skid!)
    const targetTilt = game.demo ? 0 : clamp(game.turn / 2.48, -1, 1) * 0.14 * config.hullTilt
    turnTilt = dt > 0 ? approach(turnTilt, targetTilt, 10.5, dt) : targetTilt
    const ct = Math.cos(turnTilt), st = Math.sin(turnTilt)
    visualHeadingWorld.copy(game.heading).multiplyScalar(ct).addScaledVector(game.right, st).normalize()
    visualRightWorld.crossVectors(visualHeadingWorld, game.n).normalize()

    n.copy(game.n).applyMatrix3(toView)
    forward.copy(visualHeadingWorld).applyMatrix3(toView)
    e.copy(visualRightWorld).applyMatrix3(toView)
    left.copy(e).negate()

    ice.update(game, toView, t)
    beacons.update(game, toView, t, sea.sampleHeight)
    meteors.update(game, toView, t)
    wake.update(game, scale, visualHeadingWorld)

    // Boat navigation lights boost in dim/stormy weather for crystal-clear boat visibility!
    const darkBoost = config.mode === 'moonlit' ? 1.55 : config.mode === 'storm' ? 1.38 : config.mode === 'sunset' ? 1.25 : 1.0
    const navPulse = 0.94 + 0.08 * Math.sin(t * 7.5)
    for (const sp of boatLights.sprites) {
      const s = sp.userData.baseScale * darkBoost * navPulse
      sp.scale.set(s, s, 1)
      sp.material.opacity = clamp(0.72 * darkBoost, 0.70, 1.0)
    }

    boat.quaternion.setFromRotationMatrix(m.makeBasis(left, n, forward))
    const { heave, pitch, roll } = buoyancy.update(game, scale, sea.sampleHeight, dt)
    // Extra freeboard margin on giant 2.3x storm swells keeps deck 100% dry & prevents wild airborne takeoffs
    const stormClearance = Math.max(0, config.waveHeight - 0.80) * 0.19 * scale
    const dryHeave = heave + stormClearance
    uniforms.boatHeave.value = dryHeave
    boat.position.copy(n).multiplyScalar(R + dryHeave)
    model.scale.set(0.86 * scale, 0.82 * scale, 0.755 * scale)
    const clampedPitch = clamp(pitch, -0.17, 0.13)
    const clampedRoll = clamp(roll * (0.76 + 0.24 * config.hullTilt), -0.22, 0.22)
    modelRotation.set(clampedPitch, 0, clampedRoll)
    if (impact >= 0) modelRotation.x -= Math.sin(Math.min(1, impact * 2) * Math.PI) * 0.34
    model.rotation.copy(modelRotation)

    // Collect live dynamic point lights (meteors, beacons + subtle boat prow lamp glint on waves!)
    combinedLights.length = 0
    for (let i = 0; i < meteors.activeLightCount; i++) combinedLights.push(meteors.lightPool[i])
    for (let i = 0; i < beacons.activeLightCount; i++) combinedLights.push(beacons.lightPool[i])
    if (impact < 0) {
      boatLightPos.copy(n).multiplyScalar(R + dryHeave + 1.35 * scale).addScaledVector(forward, 2.3 * scale)
      boatLightRec.x = boatLightPos.x
      boatLightRec.y = boatLightPos.y
      boatLightRec.z = boatLightPos.z
      boatLightRec.radius = 5.4 * scale
      boatLightRec.intensity = (1.15 + 1.15 * (darkBoost - 1)) * navPulse
      combinedLights.push(boatLightRec)
    }
    if (combinedLights.length > MAX_DYN_LIGHTS) {
      combinedLights.sort((a, b) => b.priority - a.priority)
    }
    const activeCount = Math.min(MAX_DYN_LIGHTS, combinedLights.length)
    uniforms.dynLightCount.value = activeCount
    for (let i = 0; i < activeCount; i++) {
      const l = combinedLights[i]
      dynLightPos[i].set(l.x, l.y, l.z, l.radius)
      dynLightCol[i].set(l.r, l.g, l.b, l.intensity)
    }

    renderer.setRenderTarget(field)
    renderer.setClearColor(0x000000, 0)
    renderer.clear()
    renderer.render(waterPass, camera)

    gravityWake.step(renderer, camera, game, dt, impact, config.interactionStrength, visualHeadingWorld, visualRightWorld)

    const mirrorDue = profile.mirrorSkip <= 1 || (frameIndex % profile.mirrorSkip) === 0 || freshRun
    if (config.reflectionStrength > 0.01 && mirrorDue) {
      reflection.render(renderer, scene, camera)
    }

    renderer.setRenderTarget(null)
    renderer.setClearColor(0x000000, 0)
    renderer.render(scene, camera)
  }

  return { draw, adapt, applyConfig }
}
