import * as T from 'three'
import { R } from './run.js'
import { contact } from './water.js'

// High-detail sculpted coastal sea-stack islands & polar glacial icebergs:
// - Indexed multi-ring organic geometry with ridged multifractal erosion, basalt/ice
//   fluting, wave-cut tidal notches, summit ridges, coastal boulders/floes, and baked AO/curvature.
// - True triplanar micro-relief PBR shader with zero UV stretching on vertical cliffs,
//   realistic weathered basalt/granite + natural moss/meadow grass, and translucent
//   sapphire-turquoise sheared glacial ice with powdery wind-packed snowdrifts.

function hash3(x, y, z, seed) {
  let n = Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(z, 2147483647) + Math.imul(seed, 1274126177)
  n = (n ^ (n >>> 13)) >>> 0
  n = Math.imul(n, 1274126177) >>> 0
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296
}

function noise3(x, y, z, seed) {
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z)
  const fx = x - xi, fy = y - yi, fz = z - zi
  const u = fx * fx * (3 - 2 * fx)
  const v = fy * fy * (3 - 2 * fy)
  const w = fz * fz * (3 - 2 * fz)
  const c000 = hash3(xi, yi, zi, seed), c100 = hash3(xi + 1, yi, zi, seed)
  const c010 = hash3(xi, yi + 1, zi, seed), c110 = hash3(xi + 1, yi + 1, zi, seed)
  const c001 = hash3(xi, yi, zi + 1, seed), c101 = hash3(xi + 1, yi, zi + 1, seed)
  const c011 = hash3(xi, yi + 1, zi + 1, seed), c111 = hash3(xi + 1, yi + 1, zi + 1, seed)
  const x00 = c000 + (c100 - c000) * u
  const x10 = c010 + (c110 - c010) * u
  const x01 = c001 + (c101 - c001) * u
  const x11 = c011 + (c111 - c011) * u
  const y0 = x00 + (x10 - x00) * v
  const y1 = x01 + (x11 - x01) * v
  return y0 + (y1 - y0) * w
}

function fbm3(x, y, z, seed) {
  let sum = 0, amp = 0.52, freq = 1.0
  for (let i = 0; i < 3; i++) {
    sum += (noise3(x * freq, y * freq, z * freq, seed + i * 31) - 0.5) * 2 * amp
    freq *= 2.12
    amp *= 0.48
  }
  return sum
}

function ridged3(x, y, z, seed) {
  const n1 = 1 - Math.abs(noise3(x, y, z, seed) * 2 - 1)
  const n2 = 1 - Math.abs(noise3(x * 2.15 + 3.1, y * 2.15 - 1.7, z * 2.15 + 0.9, seed + 19) * 2 - 1)
  return n1 * n1 * 0.65 + n2 * n2 * 0.35
}

function bergGeometry(seed, needle, outlines) {
  const baseSeed = seed >>> 0
  function rand() { seed = (Math.imul(1664525, seed) + 1013904223) >>> 0; return seed / 4294967296 }

  const pos = []
  const meta = [] // x: ridge/edge wear, y: AO, z: normalized height
  const indices = []

  function addSculptedMass(cx, cy, size, height, detail, tabular, massIdx) {
    const segs = detail ? (size > 0.25 ? 16 : 11) : 28
    const rings = detail ? (size > 0.25 ? 7 : 5) : 12
    const p1 = rand() * 6.283, p2 = rand() * 6.283, p3 = rand() * 6.283
    const stretch = 0.74 + rand() * 0.50
    const rot = rand() * Math.PI
    const cr = Math.cos(rot), sr = Math.sin(rot)
    const leanX = (rand() - 0.5) * (detail ? 0.16 : 0.22)
    const leanY = (rand() - 0.5) * (detail ? 0.16 : 0.22)
    const slopeDir = rand() * 6.283
    const slopeAmp = tabular ? 0.12 : needle ? 0.30 : 0.24
    const fluteCount = detail ? 5 : (7 + Math.floor(rand() * 5))
    const mSeed = baseSeed + massIdx * 137

    const baseContour = []
    for (let i = 0; i < segs; i++) {
      const a = (i / segs) * Math.PI * 2
      let r = 0.84
        + 0.14 * Math.cos(2 * a + p1)
        + 0.095 * Math.cos(3 * a + p2)
        + 0.055 * Math.cos(5 * a + p3)
      // Natural cleaved cliff face on one flank
      const shear = Math.max(0, Math.cos(a - p1) - 0.42)
      r -= shear * 0.28
      const ux = Math.cos(a) * r
      const uy = Math.sin(a) * r * stretch
      const rx = ux * cr - uy * sr
      const ry = ux * sr + uy * cr
      const ridgeH = Math.cos(a - slopeDir) * slopeAmp
      baseContour.push([rx, ry, a, ridgeH])
    }

    const startVert = pos.length / 3
    let waterOutline = null

    for (let rIdx = 0; rIdx <= rings; rIdx++) {
      const v = rIdx / rings // 0 = submerged skirt, 1 = summit rim
      // Elevation profile: deep underwater foundation -> tidal notch -> terraced cliff -> organic summit dome
      let zNorm
      if (v < 0.14) {
        zNorm = -0.34 + (v / 0.14) * 0.36
      } else {
        const u = (v - 0.14) / 0.86
        zNorm = 0.02 + Math.pow(u, tabular ? 0.86 : 0.94) * 0.94
      }

      // Radial width profile with realistic wave-cut undercut at waterline & natural cliff taper
      let wBase
      if (v < 0.14) {
        wBase = 1.12 - (v / 0.14) * 0.12
      } else {
        const u = (v - 0.14) / 0.86
        const undercut = -0.055 * Math.exp(-Math.pow((u - 0.09) / 0.075, 2))
        if (tabular) {
          wBase = (1.0 - 0.10 * u - 0.24 * u * u * u) + undercut
        } else if (needle) {
          wBase = Math.pow(1 - u * 0.86, 0.78) + undercut * 0.7
        } else {
          wBase = (1.0 - 0.22 * u - 0.42 * u * u) + undercut
        }
        // Subtle geological horizontal strata terrace steps
        wBase += Math.sin(u * Math.PI * 5.0 + p2) * 0.026 * (1 - u * 0.5)
      }

      const ringPts = []
      for (let i = 0; i < segs; i++) {
        const [rx, ry, ang, ridgeH] = baseContour[i]
        const sx = rx * 2.1 + cx * 1.4
        const sy = ry * 2.1 + cy * 1.4
        const sz = zNorm * 2.4

        // Sculpted 3D crags, vertical basalt/ice columns & fracture ledges
        const nCrag = fbm3(sx, sy, sz, mSeed)
        const nRidge = ridged3(sx * 1.35, sy * 1.35, sz * 1.1, mSeed + 41)
        const flute = Math.cos(ang * fluteCount + nCrag * 1.4) * 0.042 * (1 - v * 0.55)
        const radialMod = 1.0 + nCrag * 0.14 + (nRidge - 0.5) * 0.11 + flute
        const rad = size * Math.max(0.08, wBase * radialMod)

        const px = cx + rx * rad + leanX * Math.max(0, zNorm) * size
        const py = cy + ry * rad + leanY * Math.max(0, zNorm) * size

        // Organic ridge-modulated elevation
        const summitLift = Math.pow(Math.max(0, v - 0.14) / 0.86, 1.15)
        const zWarp = (nCrag * 0.09 + (nRidge - 0.45) * 0.10) * summitLift
        const pz = height * (zNorm + summitLift * ridgeH + zWarp)

        pos.push(px, py, pz)

        // Curvature/ridge wear (bright on protruding crags & sharp ridges)
        const curvature = Math.min(1, Math.max(0, 0.35 + (nRidge - 0.42) * 1.15 + Math.max(0, nCrag) * 0.45))
        // Baked AO: darker at tidal waterline/undercuts/gullies, brighter on exposed ridges/summits
        const gullyDark = Math.max(0, -nCrag) * 0.32 + Math.max(0, 0.55 - nRidge) * 0.25
        const ao = Math.min(1, Math.max(0.26, 0.62 + 0.38 * Math.min(1, Math.max(0, zNorm)) - gullyDark))
        meta.push(curvature, ao, Math.min(1, Math.max(0, zNorm)))

        if (rIdx === 2) ringPts.push([px, py, pz])
      }
      if (rIdx === 2 && size > 0.16) waterOutline = ringPts
    }

    if (waterOutline) outlines.push(waterOutline)

    // Connect rings (CCW outward winding)
    for (let rIdx = 0; rIdx < rings; rIdx++) {
      const aRow = startVert + rIdx * segs
      const bRow = startVert + (rIdx + 1) * segs
      for (let i = 0; i < segs; i++) {
        const j = (i + 1) % segs
        indices.push(aRow + i, aRow + j, bRow + i)
        indices.push(bRow + i, aRow + j, bRow + j)
      }
    }

    // Sculpted summit cap (intermediate ring + domed peak so top is NEVER flat!)
    const topRingStart = startVert + rings * segs
    const midCapStart = pos.length / 3
    const peakOffsetX = Math.cos(slopeDir) * size * 0.12
    const peakOffsetY = Math.sin(slopeDir) * size * 0.12
    for (let i = 0; i < segs; i++) {
      const k = (topRingStart + i) * 3
      const tx = pos[k], ty = pos[k + 1], tz = pos[k + 2]
      const mx = cx + leanX * size + (tx - (cx + leanX * size)) * 0.46 + peakOffsetX * 0.5
      const my = cy + leanY * size + (ty - (cy + leanY * size)) * 0.46 + peakOffsetY * 0.5
      const nTop = fbm3(mx * 2.4, my * 2.4, 2.8, mSeed + 77)
      const mz = tz + height * ((tabular ? 0.045 : needle ? 0.11 : 0.085) + nTop * 0.055)
      pos.push(mx, my, mz)
      meta.push(0.55 + nTop * 0.3, 0.92, 0.98)
    }
    const peakVert = pos.length / 3
    const peakN = fbm3(cx * 2.0, cy * 2.0, 3.2, mSeed + 99)
    const peakZ = height * ((tabular ? 0.99 : needle ? 1.12 : 1.06) + peakN * 0.06)
    pos.push(cx + leanX * size + peakOffsetX, cy + leanY * size + peakOffsetY, peakZ)
    meta.push(0.75, 1.0, 1.0)

    for (let i = 0; i < segs; i++) {
      const j = (i + 1) % segs
      indices.push(topRingStart + i, topRingStart + j, midCapStart + i)
      indices.push(midCapStart + i, topRingStart + j, midCapStart + j)
      indices.push(midCapStart + i, midCapStart + j, peakVert)
    }
  }

  const tabular = !needle && (seed % 3 === 0)
  let massIdx = 0
  addSculptedMass(0, 0, 0.98, tabular ? 0.80 : 1.0, false, tabular, massIdx++)

  // Sculpted shoulder buttresses & coastal rock ledges
  const steps = needle ? 2 : 3
  for (let i = 0; i < steps; i++) {
    const a = 6.283 * (i + 0.35 * rand()) / steps
    const d = 0.48 + rand() * 0.22
    addSculptedMass(Math.cos(a) * d, Math.sin(a) * d, 0.34 + rand() * 0.22, 0.28 + rand() * 0.36, true, i === 0, massIdx++)
  }

  // Wave-washed perimeter boulders & small detached ice floes
  const floes = needle ? 3 : 5
  for (let i = 0; i < floes; i++) {
    const a = rand() * 6.283
    const d = 0.86 + rand() * 0.26
    addSculptedMass(Math.cos(a) * d, Math.sin(a) * d, 0.10 + rand() * 0.14, 0.07 + rand() * 0.10, true, false, massIdx++)
  }

  const geo = new T.BufferGeometry()
  geo.setAttribute('position', new T.Float32BufferAttribute(pos, 3))
  geo.setAttribute('aMeta', new T.Float32BufferAttribute(meta, 3))
  geo.setIndex(indices)
  geo.computeVertexNormals()
  return geo
}

const iceVert = /*glsl*/`
  attribute vec3 aMeta;
  varying vec3 norm;
  varying vec3 localNorm;
  varying vec3 location;
  varying vec3 local;
  varying vec3 up;
  varying vec3 vMeta;
  varying float altitude;
  void main(){
    vec3 base=instanceMatrix[3].xyz;
    up=normalize(base);
    local=position;
    localNorm=normalize(normal);
    vMeta=aMeta;
    location=(instanceMatrix*vec4(position,1.)).xyz;
    altitude=length(location)-42.;
    mat3 m=mat3(instanceMatrix);
    norm=normalize(m*(normal/vec3(dot(m[0],m[0]),dot(m[1],m[1]),dot(m[2],m[2]))));
    gl_Position=projectionMatrix*viewMatrix*vec4(location,1.);
  }`

const iceFrag = /*glsl*/`
  varying vec3 norm;
  varying vec3 localNorm;
  varying vec3 location;
  varying vec3 local;
  varying vec3 up;
  varying vec3 vMeta;
  varying float altitude;
  uniform sampler2D swell;
  uniform vec3 sunDir;
  uniform vec3 sunColor;
  uniform vec3 skyZenith;
  uniform vec3 skyHorizon;
  uniform vec3 shallowColor;
  uniform vec3 grassTint;
  uniform vec3 rockTint;
  uniform float islandBiome; // 0.0 = Rocky & Grassy Coastal Island, 1.0 = Polar Glacial Iceberg
  uniform float exposure;
  uniform int dynLightCount;
  uniform vec4 dynLightPos[8];
  uniform vec4 dynLightCol[8];

  vec3 aces(vec3 x){
    const float a=2.51, b=0.03, c=2.43, d=0.59, e=0.14;
    return clamp((x*(a*x+b))/(x*(c*x+d)+e),0.,1.);
  }

  // Zero-stretch triplanar sampling across cliffs, overhangs and summits
  vec4 triSample(vec3 p, vec3 w){
    vec4 s=vec4(0.);
    if(w.x>.04) s+=texture2D(swell, p.yz)*w.x;
    if(w.y>.04) s+=texture2D(swell, p.xz)*w.y;
    if(w.z>.04) s+=texture2D(swell, p.xy)*w.z;
    return s;
  }

  void main() {
    vec3 baseN=normalize(norm);
    vec3 eye=normalize(cameraPosition-location);
    vec3 key=sunDir;

    vec3 tw=abs(localNorm);
    tw=tw*tw*tw;
    tw/=max(1e-4, tw.x+tw.y+tw.z);

    // Multi-scale triplanar rock strata & fine mineral/ice grain (zero UV stretching!)
    vec3 pMacro=vec3(local.x*1.15, local.y*1.15, local.z*2.35);
    vec4 strata=triSample(pMacro, tw);
    vec4 cracks=triSample(pMacro*2.15 + strata.rgb*.14, tw);
    vec4 micro=triSample(local*4.6 + cracks.rgb*.08, tw);

    float topFace=dot(up, baseN);
    float curvature=vMeta.x;
    float ao=vMeta.y;

    // Fine tangent-space micro-relief bump from triplanar strata & fractures
    vec3 dPosX=dFdx(location);
    vec3 dPosY=dFdy(location);
    float ridgeCracks=abs(cracks.a-.5)*2.0;
    float bumpH=(strata.b-.5)*.42 + (cracks.a-.5)*.38 - ridgeCracks*.18 + (micro.b-.5)*.26;
    vec3 r1=cross(dPosY, baseN);
    vec3 r2=cross(baseN, dPosX);
    float det=dot(dPosX, r1);
    vec3 surfGrad=sign(det)*(dFdx(bumpH)*r1 + dFdy(bumpH)*r2);

    float hemiBright=smoothstep(-.60,.58,dot(up,key));
    vec3 skyAmb=mix(skyZenith*.75,skyHorizon*1.04,.48);
    float nv=clamp(dot(baseN,eye),.04,1.);

    vec3 col;
    vec3 n;
    float specMask;

    if(islandBiome < .5){
      // === PHOTOREALISTIC COASTAL BASALT/GRANITE SEA STACKS & NATURAL MEADOW TURF ===
      vec4 turf=topFace>.22 ? texture2D(swell, local.xy*3.4 + strata.rg*.12) : strata;
      float splashLine=smoothstep(.42, 1.48, altitude + .38*(strata.b-.5) + .18*(cracks.b-.5));
      float grassNoise=.22*(turf.b-.5) + .16*(cracks.b-.5) + .08*(strata.a-.5);
      // Grass clings organically to upper ledges & sheltered saddles, letting rocky crags break through!
      float cragBreak=smoothstep(.62, .90, curvature*.72 + ridgeCracks*.45);
      float grassMask=smoothstep(.58, .80, topFace + grassNoise) * splashLine * (1. - cragBreak*.72);
      float mossCollar=smoothstep(.36, .66, topFace + grassNoise*.85) * smoothstep(.28, 1.15, altitude) * (1. - grassMask);

      float bumpAmp=mix(.36, .14, grassMask);
      n=normalize(baseN - surfGrad*(bumpAmp/max(abs(det), 1e-4)));
      float ndl=max(0., dot(n, key));
      float wrapNdl=clamp(dot(n, key)*.52 + .48, 0., 1.);

      // Stratified coastal basalt, warm weathered granite veins, pale bleached ridge wear & dark fissures
      float sedBand=.5 + .5*sin(local.z*16.5 + strata.b*4.5 + cracks.a*2.2);
      float crevice=smoothstep(.56, .92, ridgeCracks);
      vec3 deepBasalt=rockTint*vec3(.30, .33, .38);
      vec3 weatheredGranite=rockTint*vec3(1.16, 1.08, .96);
      vec3 warmOchre=rockTint*vec3(1.24, 1.00, .74);
      vec3 rockAlbedo=mix(deepBasalt, weatheredGranite, smoothstep(.22, .78, strata.b*.52 + sedBand*.48));
      rockAlbedo=mix(rockAlbedo, warmOchre, smoothstep(.62, .90, cracks.b*sedBand)*.42);
      // Mineral edge-wear along exposed rocky ridges
      rockAlbedo=mix(rockAlbedo, rockAlbedo*1.28 + vec3(.06,.058,.052), smoothstep(.58,.92,curvature)*.45);
      rockAlbedo*=1. - crevice*.54;
      rockAlbedo*=.86 + .28*micro.a;

      // Rich organic coastal hillside turf (deep olive moss, emerald meadow & sunlit dry coastal grass)
      float turfVar=clamp(turf.b*.52 + turf.a*.48 + (micro.b-.5)*.40, 0., 1.);
      vec3 darkMoss=grassTint*vec3(.36, .58, .32);
      vec3 coastalMeadow=grassTint*vec3(.78, .84, .44);
      vec3 dryGoldenTip=grassTint*vec3(1.12, 1.02, .56);
      vec3 grassAlbedo=mix(darkMoss, coastalMeadow, smoothstep(.20, .72, turfVar));
      grassAlbedo=mix(grassAlbedo, dryGoldenTip, smoothstep(.56, .92, turf.a*curvature));
      grassAlbedo*=.74 + .48*micro.b;
      vec3 soilMoss=mix(rockAlbedo*.54, darkMoss*.82, .62);

      vec3 albedo=mix(rockAlbedo, soilMoss, mossCollar*.85);
      albedo=mix(albedo, grassAlbedo, grassMask);

      // Glossy wave-washed dark tidal basalt belt + pale dried sea-salt rim just above tide
      float wetBand=(1. - smoothstep(.04, .92, altitude + .28*(strata.b-.5))) * (1. - grassMask);
      float saltLine=exp(-pow((altitude - .92 - .20*(strata.b-.5))/.22, 2.)) * (1. - grassMask) * .16;
      albedo=mix(albedo, albedo*.32, wetBand*.84) + vec3(.14,.15,.16)*saltLine*micro.a;

      // Realistic sunlit coastal lighting with baked AO & soft sky bounce
      float shadowAO=mix(.46, 1.0, ao);
      vec3 direct=sunColor*(.05 + 1.46*ndl)*(.40 + .60*hemiBright)*mix(.58, 1.0, ao);
      vec3 indirect=mix(skyZenith*.44, skyAmb, .35 + .55*max(0., topFace))*(.44 + .24*wrapNdl)*shadowAO;
      // Subtle turquoise bounce light reflected up from the ocean onto lower cliff undersides
      vec3 seaBounce=shallowColor*(1. - smoothstep(-.1, 1.8, altitude))*(.22 + .28*max(0., -topFace))*.42;
      col=albedo*(indirect + direct) + albedo*seaBounce;

      // Translucent sunlit grass blade rim & wet basalt glassy Fresnel specular
      float grassRim=pow(1. - abs(dot(n, eye)), 2.5)*grassMask*ndl;
      col+=dryGoldenTip*sunColor*grassRim*.38;

      vec3 halfVec=normalize(key + eye);
      float specPow=mix(mix(32., 12., grassMask), 110., wetBand);
      specMask=mix(mix(.18, .03, grassMask), 1.05, wetBand);
      col+=sunColor*pow(max(0., dot(n, halfVec)), specPow)*specMask*(.45 + .55*ao);

      float fres=pow(1. - nv, 4.0)*wetBand;
      col=mix(col, mix(skyZenith, skyHorizon, .66), fres*.48);
    }else{
      // === PHOTOREALISTIC SHEARED TRANSLUCENT GLACIAL ICEBERGS & WIND-PACKED SNOW ===
      float driftNoise=.22*(strata.b-.5) + .16*(cracks.b-.5) + .06*(micro.a-.5);
      // Powdery snow settles on horizontal shelves & domes, leaving sheared vertical glacial crystal cliffs bare
      float snowMask=smoothstep(.60, .82, topFace + driftNoise) * smoothstep(.22, .95, altitude + .25*strata.b);
      float frostRim=smoothstep(.44, .68, topFace + driftNoise) * (1. - snowMask) * smoothstep(.35, 1.1, altitude);

      float bumpAmp=mix(.28, .055, snowMask);
      n=normalize(baseN - surfGrad*(bumpAmp/max(abs(det), 1e-4)));
      float ndl=max(0., dot(n, key));
      float wrapNdl=clamp(dot(n, key)*.58 + .42, 0., 1.);

      // Ancient compressed glacial ice strata (deep cobalt core -> electric cyan-aqua fractures -> translucent pale edges)
      float iceLayers=.5 + .5*sin(local.z*22.0 + strata.b*5.0);
      float fracture=smoothstep(.52, .90, ridgeCracks);
      vec3 abyssGlacier=vec3(.012, .22, .48);
      vec3 sapphireIce=vec3(.06, .52, .78);
      vec3 turquoiseCrystal=vec3(.24, .78, .94);
      vec3 glacialIce=mix(abyssGlacier, sapphireIce, smoothstep(-.12, .75, vMeta.z + .16*(strata.b-.5)));
      glacialIce=mix(glacialIce, turquoiseCrystal, smoothstep(.42, .90, curvature*.70 + iceLayers*.38)*.72);
      // Deep cobalt internal fracture veins & bright caught-air crystal streaks
      glacialIce=mix(glacialIce, vec3(.018, .36, .66), fracture*.58);
      glacialIce+=vec3(.16, .28, .34)*smoothstep(.70, .96, strata.a*micro.a);

      vec3 snowAlbedo=mix(vec3(.88, .95, 1.0), vec3(.98, .995, 1.0), smoothstep(.3, .8, ao));
      vec3 albedo=mix(glacialIce, mix(glacialIce, snowAlbedo, .62), frostRim);
      albedo=mix(albedo, snowAlbedo, snowMask);

      // Rich polar lighting with crisp blue ambient snow shadows & baked cavity AO
      float shadowAO=mix(.54, 1.0, ao);
      vec3 iceShadow=mix(vec3(.04, .24, .48), skyAmb, .46);
      vec3 direct=sunColor*(.08 + 1.38*ndl)*(.44 + .56*hemiBright)*mix(.66, 1.0, ao);
      vec3 indirect=mix(iceShadow, skyAmb, .30 + .58*max(0., topFace))*(.44 + .28*wrapNdl)*shadowAO;
      col=albedo*(indirect + direct);

      // Luminous internal glacial subsurface scattering (glowing turquoise ridges & backlit walls!)
      float backScatter=pow(clamp(dot(eye, normalize(-key + n*.36)), 0., 1.), 2.2);
      float thinEdge=pow(1. - abs(dot(n, eye)), 1.9) * (.45 + .55*curvature);
      vec3 sssTint=mix(vec3(.04, .70, .94), shallowColor, .35);
      col+=sssTint*sunColor*(backScatter*1.05 + thinEdge*.46)*(1. - snowMask*.82)*(.42 + .58*hemiBright);

      // Sharp glassy specular glints on sheared ice facets + fine crystalline snow sparkles
      vec3 halfVec=normalize(key + eye);
      float specPow=mix(135., 20., snowMask);
      specMask=mix(1.25, .14, snowMask);
      col+=sunColor*pow(max(0., dot(n, halfVec)), specPow)*specMask;

      float snowSparkle=pow(max(0., micro.a*cracks.a), 7.5)*snowMask*ndl;
      col+=sunColor*snowSparkle*1.85;

      // Sky Fresnel sheen on glossy meltwater-sheared ice
      float fres=pow(1. - nv, 3.4);
      col=mix(col, mix(skyZenith, skyHorizon, .68)*1.15, fres*mix(.58, .08, snowMask)*(.42 + .58*hemiBright));

      // Wet glassy wave-cut turquoise ice shelf at waterline
      float wetBand=1. - smoothstep(-.02, .62, altitude + .22*(strata.b-.5));
      vec3 wetIce=col*.40 + mix(abyssGlacier, vec3(.06,.66,.84), .60)*(skyAmb*.48 + sunColor*.44);
      col=mix(col, wetIce, wetBand*.80);
    }

    // Dynamic point lights reflecting off cliff/ice facets
    for(int i=0;i<8;i++){
      if(i>=dynLightCount)break;
      vec4 lp=dynLightPos[i];
      vec4 lc=dynLightCol[i];
      vec3 toL=lp.xyz-location;
      float d2=dot(toL,toL);
      float rad=max(1.,lp.w);
      float atten=lc.a/(1.+d2/(rad*rad));
      if(atten<.006)continue;
      float d=sqrt(d2);
      vec3 ld=toL/max(d,1e-4);
      float lndl=max(0.,dot(n,ld));
      vec3 lh=normalize(ld+eye);
      float lspec=pow(max(0.,dot(n,lh)),48.)*specMask;
      col+=(vec3(.22)*lndl+vec3(lspec))*lc.rgb*atten*exp(-d/(rad*1.05));
    }

    col=aces(max(col,vec3(0.))*exposure);
    gl_FragColor=vec4(col,1.);
    #include <colorspace_fragment>
  }`

const TILE = 80
function footprint(atlas, index, paths) {
  const x0 = (index % 4) * TILE, y0 = Math.floor(index / 4) * TILE
  for (let y = 0; y < TILE; y++) {
    for (let x = 0; x < TILE; x++) {
      const u = ((x + 0.5) / TILE - 0.5) * 5, v = ((y + 0.5) / TILE - 0.5) * 5
      let dist = 1.5
      for (const path of paths) {
        let inside = false, best = 4
        for (let j = 0, i = path.length - 1; j < path.length; i = j++) {
          const a = path[i], b = path[j], dx = b[0] - a[0], dy = b[1] - a[1]
          const px = u - a[0], py = v - a[1]
          if ((a[1] > v) !== (b[1] > v) && px < py * dx / dy) inside = !inside
          const h = Math.min(1, Math.max(0, (px * dx + py * dy) / (dx * dx + dy * dy)))
          const ex = px - h * dx, ey = py - h * dy
          best = Math.min(best, ex * ex + ey * ey)
        }
        dist = Math.min(dist, Math.sqrt(best) * (inside ? -1 : 1))
      }
      atlas[(y0 + y) * TILE * 4 + x0 + x] = Math.min(255, Math.max(0, 96 + dist * 100))
    }
  }
}

const shoreVert = /*glsl*/`
  attribute vec4 stage;
  uniform vec3 sunDir;
  varying vec4 level;
  varying vec2 st;
  varying vec2 shadowDir;
  varying float facing;
  void main(){
    level=stage;
    st=position.xy;
    vec3 n=normalize((instanceMatrix*vec4(st,0.,1.)).xyz);
    shadowDir=vec2(dot(instanceMatrix[0].xyz,sunDir),dot(instanceMatrix[1].xyz,sunDir))/max(.5,stage.z);
    facing=smoothstep(.04,.31,n.z);
    gl_Position=vec4(n.xy,0.,1.);
  }`

const shoreFrag = /*glsl*/`
  uniform sampler2D swell;
  uniform sampler2D outlines;
  uniform float t;
  varying vec4 level;
  varying vec2 st;
  varying vec2 shadowDir;
  varying float facing;
  float dist(vec2 q){
    vec2 cell=vec2(mod(level.w,4.),floor(level.w*.25));
    vec2 uv=cell+clamp(.5+q*.2,.008,.992);
    return texture2D(outlines,uv*vec2(.25,.5)).r*2.55-.96;
  }
  void main(){
    float reveal=level.y;
    float r=level.z;
    vec2 u=st*r;
    vec4 chop=texture2D(swell,u*.075+t*vec2(.017,-.024));
    vec4 noise=texture2D(swell,u*.23+t*vec2(.042,-.015)+.045*chop.rg);
    float d=dist(st/(.73+.27*reveal))*r;
    float curl=(chop.a-.5)*.72+(noise.b-.5)*.46;
    float wave=sin(5.2*d-3.15*t+3.0*chop.a);
    float edge=max(0.,d+curl+.12*wave);
    float reach=exp(-edge*1.08);
    float white=1.-smoothstep(-.10,.30,d+.62*curl);
    float froth=clamp(.58*white+.64*reach*smoothstep(.24,.90,noise.a+.45*chop.b)
           +.24*reach*pow(.5+.5*wave,4.0),0.,1.);
    float surge=(.54+.38*wave+.20*chop.g)*exp(-edge*.80);
    float shadow=1.-smoothstep(-.22,.42,dist(st+.52*shadowDir)+.16*curl);
    float shallow=exp(-edge*.56)*(.76+.30*chop.b);
    float under=(1.-smoothstep(-.18,1.72,d+.45*curl))*(.82+.18*sin(t*4.5));
    float surfacing=exp(-abs(d-.85-.46*sin(t*3.4)+curl)*2.8);
    vec4 lift=vec4(.28*surfacing,.34*surfacing,under,0.);
    vec4 ice=vec4(surge,froth,shallow,.78*shadow);
    float bounds=1.-smoothstep(1.77,2.4,max(abs(st.x),abs(st.y)));
    gl_FragColor=mix(lift,ice,reveal)*facing*level.x*bounds;
  }`

const MAX = 96
const e = new T.Vector3(), f = e.clone(), n = e.clone(), m = new T.Matrix4(), pos = e.clone()

export class Ice {
  constructor(scene, waterPass, uniforms) {
    const add = (parent, geo, mat) => {
      const mesh = new T.InstancedMesh(geo, mat, MAX)
      mesh.instanceMatrix.setUsage(T.DynamicDrawUsage)
      mesh.frustumCulled = false
      parent.add(mesh)
      return mesh
    }
    const mat = new T.ShaderMaterial({ uniforms, vertexShader: iceVert, fragmentShader: iceFrag, side: T.FrontSide })
    const atlas = new Uint8Array(TILE * TILE * 8)
    this.bergs = Array.from({ length: 8 }, (_, i) => {
      const paths = []
      const geo = bergGeometry(65 + i * 193, i >= 5, paths)
      footprint(atlas, i, paths)
      return add(scene, geo, mat)
    })
    const outlines = new T.DataTexture(atlas, TILE * 4, TILE * 2, T.RedFormat)
    outlines.magFilter = outlines.minFilter = T.LinearFilter
    outlines.needsUpdate = true
    const plane = new T.PlaneGeometry(5, 5, 6, 6)
    this.level = new T.InstancedBufferAttribute(new Float32Array(MAX * 4), 4).setUsage(T.DynamicDrawUsage)
    plane.setAttribute('stage', this.level)
    this.shore = add(
      waterPass,
      plane,
      new T.ShaderMaterial({
        uniforms: { ...uniforms, outlines: { value: outlines } },
        vertexShader: shoreVert,
        fragmentShader: shoreFrag,
        ...contact,
      })
    )
  }

  update(game, toView, t) {
    for (const b of this.bergs) b.count = 0
    const shore = this.shore
    shore.count = 0
    for (const rock of game.rocks) {
      const { r, h, id, spike, rise, show } = rock
      n.copy(rock.n).applyMatrix3(toView)
      if (n.z < -0.46 || !show) continue
      const type = spike ? 5 + id % 3 : id % 5, mesh = this.bergs[type]
      if (Math.abs(rock.n.y) < 0.96) e.set(0, 1, 0)
      else e.set(1, 0, 0)
      e.cross(rock.n).normalize().applyAxisAngle(rock.n, id * 2.4).applyMatrix3(toView)
      f.crossVectors(n, e)
      m.makeBasis(e, f, n).scale(pos.set(r, r, h))
      if (n.z > -0.08 && shore.count < MAX) {
        m.setPosition(pos.copy(n).multiplyScalar(R))
        this.level.setXYZW(shore.count, show, rise, r, type)
        shore.setMatrixAt(shore.count++, m)
      }
      if (!rise) continue
      const sink = (1 - rise) * (h * 1.25 + 0.9)
      m.setPosition(pos.copy(n).multiplyScalar(R - 0.18 + Math.sin(t * 1.7 + id) * 0.068 - sink))
      mesh.setMatrixAt(mesh.count++, m)
    }
    for (const b of this.bergs) if (b.count) b.instanceMatrix.needsUpdate = true
    shore.instanceMatrix.needsUpdate = true
    this.level.needsUpdate = true
  }
}
