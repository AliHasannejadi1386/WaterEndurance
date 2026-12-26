import * as T from 'three'
import { R } from './run.js'
import { contact } from './water.js'

// Cinematic 3D Fiery Meteors with Pure Blazing Fire Trail + Conformal Ocean Target Markers +
// Realistic Water Splash Crown & Geyser (no artificial smoke blobs or diffuse flash discs!)
// + Wave-Facet-Only Fire Reflections on the Ocean!

const MAX_METEORS = 6
const FIRE_TRAIL_PARTICLES = 170
const SPLASH_PARTICLES = 320

function buildMeteorRockGeo() {
  const geo = new T.IcosahedronGeometry(0.92, 2)
  const pos = geo.attributes.position
  const v = new T.Vector3()
  const cArr = new Float32Array(pos.count * 3)
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i)
    const n1 = Math.sin(v.x * 4.2 + 1.1) * Math.cos(v.y * 3.8 - 0.5) * Math.sin(v.z * 4.6 + 0.3)
    const n2 = Math.cos(v.x * 8.5 - v.z * 7.2) * 0.11
    const scale = 0.88 + 0.24 * n1 + n2
    pos.setXYZ(i, v.x * scale, v.y * scale, v.z * scale)
    cArr[3 * i] = 1.0; cArr[3 * i + 1] = 0.48; cArr[3 * i + 2] = 0.08
  }
  geo.setAttribute('color', new T.BufferAttribute(cArr, 3))
  geo.computeVertexNormals()
  return geo
}

const meteorCoreVert = /*glsl*/`
  varying vec3 localPos;
  varying vec3 worldNorm;
  varying vec3 worldPos;
  void main(){
    localPos=position;
    vec4 wp=modelMatrix*vec4(position,1.);
    worldPos=wp.xyz;
    worldNorm=normalize(mat3(modelMatrix)*normal);
    gl_Position=projectionMatrix*viewMatrix*wp;
  }`

const meteorCoreFrag = /*glsl*/`
  uniform float t;
  uniform sampler2D swell;
  varying vec3 localPos;
  varying vec3 worldNorm;
  varying vec3 worldPos;
  void main(){
    vec3 p=normalize(localPos);
    vec2 uv=vec2(atan(p.x,p.z)*.32, p.y*.65)+vec2(t*.15,-t*.22);
    float n1=texture2D(swell,uv*1.8).b;
    float n2=texture2D(swell,uv*4.2+n1*.15).a;
    float heatFace=smoothstep(-.25,.88,-p.z);
    float crack=smoothstep(.40,.80,n1*.55+n2*.55);
    vec3 crust=vec3(.08,.035,.02);
    vec3 magma=mix(vec3(1.6,.36,.04),vec3(3.0,1.65,.48),clamp(crack+heatFace*.68,0.,1.));
    vec3 col=mix(crust,magma,clamp(crack*.88+heatFace*.78,0.,1.));
    vec3 eye=normalize(cameraPosition-worldPos);
    float rim=pow(1.-max(0.,dot(normalize(worldNorm),eye)),2.0);
    col+=vec3(2.8,1.25,.24)*rim*(.70+.55*heatFace);
    gl_FragColor=vec4(col,1.);
  }`

// Sleek incandescent plasma sheath hugging the meteor's fiery wake (pure fire, zero smoke!)
const fireTailVert = /*glsl*/`
  varying vec2 vUv;
  varying float facing;
  void main(){
    vUv=uv;
    vec3 wn=normalize(mat3(modelMatrix)*normal);
    vec3 wp=(modelMatrix*vec4(position,1.)).xyz;
    vec3 eye=normalize(cameraPosition-wp);
    facing=abs(dot(wn,eye));
    gl_Position=projectionMatrix*viewMatrix*vec4(wp,1.);
  }`

const fireTailFrag = /*glsl*/`
  uniform float t;
  uniform sampler2D swell;
  varying vec2 vUv;
  varying float facing;
  void main(){
    float along=vUv.y;
    vec2 flow=vec2(vUv.x*2.6, along*2.8 - t*6.8);
    float n1=texture2D(swell,flow).b;
    float n2=texture2D(swell,flow*2.3+vec2(.21,-t*3.8)).a;
    float flame=n1*.58+n2*.42;
    float taper=(1.-smoothstep(.02,.98,along+.22*(flame-.5)))*smoothstep(0.,.06,along);
    float edgeSoft=pow(clamp(facing,0.,1.),.72);
    float alpha=taper*edgeSoft*(.68+.62*flame);
    if(alpha<.02)discard;
    vec3 core=vec3(3.2,2.45,1.2);
    vec3 midFlame=vec3(2.6,.78,.09);
    vec3 outerFire=vec3(1.4,.18,.01);
    vec3 col=mix(core,midFlame,smoothstep(.04,.38,along));
    col=mix(col,outerFire,smoothstep(.35,.88,along));
    gl_FragColor=vec4(col,clamp(alpha*1.25,0.,1.));
  }`

// Dynamic multi-particle blazing fire & ember trail streaking behind the meteor!
const fireParticlesVert = /*glsl*/`
  attribute vec4 seed;
  uniform vec3 mHead;
  uniform vec3 mAxis;
  uniform vec3 mSideA;
  uniform vec3 mSideB;
  uniform float t;
  uniform float pixel;
  varying float life;
  varying float spark;
  void main(){
    float u=seed.x;
    float ang=seed.y*6.283185;
    float v1=seed.z;
    float v2=seed.w;
    spark=step(.64,u);
    float rate=mix(3.2,2.1,spark)+v1*2.4;
    life=fract(u*3.7+t*rate);
    // Stream straight back along +mAxis (away from impact point) with flickering flame curl
    float trailLen=mix(14.5,24.0,spark)*(.55+.45*v2);
    float along=life*trailLen;
    float spread=mix(.85*(1.-life*.72), .45+life*(1.35+v1*1.4), spark);
    float swirl=ang+life*(2.8+v2*3.0);
    vec3 offset=mAxis*along
      +(mSideA*cos(swirl)+mSideB*sin(swirl))*spread*(.35+.65*v1);
    vec3 pos=mHead+offset;
    gl_Position=projectionMatrix*viewMatrix*vec4(pos,1.);
    float sz=spark>.5 ? (.11+.14*v2)*(1.-life*.65) : (.44+.52*v1)*(1.-life*.82);
    gl_PointSize=pixel*sz;
  }`

const fireParticlesFrag = /*glsl*/`
  varying float life;
  varying float spark;
  void main(){
    float d=length(gl_PointCoord-.5);
    if(d>.5)discard;
    float core=pow(1.-smoothstep(.02,.5,d), spark>.5 ? 1.5 : 2.1);
    float fade=smoothstep(0.,.08,life)*(1.-smoothstep(.35,1.,life));
    vec3 whiteHot=vec3(3.0,2.35,1.15);
    vec3 blaze=vec3(2.4,.75,.08);
    vec3 ember=vec3(1.25,.16,.01);
    vec3 col=mix(whiteHot,blaze,smoothstep(.0,.36,life));
    col=mix(col,ember,smoothstep(.32,.90,life));
    float alpha=core*fade*(spark>.5 ? 1.0 : .78);
    if(alpha<.01)discard;
    gl_FragColor=vec4(col,alpha);
  }`

// Conformal ocean target warning marker projected cleanly onto the curved sea surface
const markerVert = /*glsl*/`
  uniform vec3 mPos;
  uniform vec3 mRight;
  uniform vec3 mUp;
  uniform float mRadius;
  varying vec2 p;
  void main(){
    p=position.xy;
    vec3 world=normalize(42.*mPos+(mRight*p.x+mUp*p.y)*mRadius)*(42.48);
    gl_Position=projectionMatrix*viewMatrix*vec4(world,1.);
  }`

const markerFrag = /*glsl*/`
  uniform float progress;
  uniform float t;
  varying vec2 p;
  void main(){
    float r=length(p);
    if(r>1.05)discard;
    float ang=atan(p.y,p.x);
    float outerRing=exp(-pow((r-.92)/.048,2.));
    float dash=.58+.42*sin(ang*8.+t*4.5);
    float outer=outerRing*dash;
    float innerTarget=mix(.92,.06,pow(clamp(progress,0.,1.),1.2));
    float innerRing=exp(-pow((r-innerTarget)/.042,2.))*(.75+.35*progress);
    float crossMask=(exp(-pow(p.x/.028,2.))+exp(-pow(p.y/.028,2.)))*smoothstep(.18,.28,r)*(1.-smoothstep(.74,.86,r));
    float centerGlow=exp(-r*r*10.)*(.25+.75*progress*progress);
    float fill=(1.-smoothstep(.0,.95,r))*(.14+.22*progress*progress)*(.82+.18*sin(t*14.));
    float alpha=clamp(outer*.95+innerRing*1.05+crossMask*.55+centerGlow*.85+fill,0.,1.)*smoothstep(0.,.14,progress);
    vec3 dangerRed=vec3(1.0,.20,.08);
    vec3 hotOrange=vec3(1.0,.68,.18);
    vec3 coreWhite=vec3(1.0,.96,.82);
    vec3 col=mix(dangerRed,hotOrange,clamp(progress*.75+innerRing*.45,0.,1.));
    col=mix(col,coreWhite,clamp(centerGlow*.7+innerRing*progress*.5,0.,1.));
    gl_FragColor=vec4(col,alpha*.92);
  }`

// Water contact pass for meteor splashdown: expanding physical shockwave ring + organic broken splash foam
const craterVert = /*glsl*/`
  uniform vec3 mPos;
  uniform vec3 mRight;
  uniform vec3 mUp;
  uniform float mScale;
  varying vec2 p;
  varying float facing;
  void main(){
    p=position.xy;
    vec3 n=normalize(42.*mPos+(mRight*p.x+mUp*p.y)*mScale);
    facing=smoothstep(.04,.30,n.z);
    gl_Position=vec4(n.xy,0.,1.);
  }`

const craterFrag = /*glsl*/`
  uniform sampler2D swell;
  uniform float impactAge;
  uniform float t;
  varying vec2 p;
  varying float facing;
  void main(){
    float r=length(p);
    if(r>1.0)discard;
    float ang=atan(p.y,p.x);
    vec4 n1=texture2D(swell,p*3.4+vec2(t*.09,-t*.07));
    vec4 n2=texture2D(swell,p*7.2-vec2(t*.14,t*.11)+n1.rg*.16);
    float rays=.55+.45*sin(ang*11.+n1.b*5.5)*cos(ang*7.-n2.a*4.2);
    float swirl=(n1.b-.5)*.28+(n2.a-.5)*.18;
    float fade=1.-smoothstep(1.6,3.5,impactAge);
    float rn=r+swirl*.26;

    float shockR=.11+impactAge*.24;
    float shockBand=exp(-pow((rn-shockR)/(.045+.022*impactAge),2.))*(1.-smoothstep(.35,2.7,impactAge));
    float secondR=max(0.,shockR-.17);
    float secondBand=exp(-pow((rn-secondR)/(.042+.02*impactAge),2.))*smoothstep(.28,.65,impactAge)*(1.-smoothstep(.9,2.8,impactAge));

    // Remove artificial painted surface foam ring; keep crisp underwater aerated white-turquoise glow
    // and physical expanding tsunami wave rings (plus subtle brief center fizz right at splashdown)
    float centerFizz=(1.-smoothstep(.02,.20,rn))*exp(-impactAge*2.4)*(.45+.55*n2.b)*.22;
    float bubbles=(1.-smoothstep(.04,.46+impactAge*.08,rn))*(.58+.52*n1.a*rays)*fade;
    float cavity=(1.-smoothstep(.0,.26,r))*exp(-impactAge*2.4)*.85;
    float ringTrough=exp(-pow((rn-(shockR-.072))/.052,2.))*(1.-smoothstep(.35,2.4,impactAge))*.58;

    float elev=(shockBand*1.42+secondBand*.68)*fade;
    float edgeMask=1.-smoothstep(.82,1.0,r);
    gl_FragColor=vec4(elev,centerFizz,bubbles,cavity+ringTrough)*facing*edgeMask;
  }`

// Pure Realistic Water Impact: Ballistic 360° Water Splash Crown + Central Worthington Water Geyser + Fiery Sparks!
// (Zero unnatural puffy white smoke balls!)
const splashVert = /*glsl*/`
  attribute vec4 seed;
  uniform vec3 mPos;
  uniform vec3 mRight;
  uniform vec3 mUp;
  uniform float impactAge;
  uniform float pixel;
  varying float alpha;
  varying float isSpark;
  varying float shimmer;
  void main(){
    float u=seed.x;
    float ang=seed.y*6.283185;
    float v1=seed.z;
    float v2=seed.w;
    float age=max(0.,impactAge);
    vec2 radial=vec2(cos(ang),sin(ang));
    vec2 horiz=vec2(0.);
    float lift=0.;
    float pSize=1.;
    alpha=0.;
    isSpark=0.;
    shimmer=v2;

    if(u<.50){
      // 1) Crisp 360-degree ballistic water splash crown & arcing ocean spray droplets
      float t0=max(0.,age-v2*.05);
      float life=t0/(.72+.68*v1);
      if(life<1.){
        float speedR=3.8+v1*8.4;
        float speedZ=5.8+v2*8.4;
        horiz=radial*(1.0+speedR*t0);
        lift=max(0.,speedZ*t0-9.6*t0*t0);
        alpha=smoothstep(0.,.05,life)*(1.-smoothstep(.56,1.,life))*(.62+.34*v2);
        pSize=.16+v1*.26+life*.14;
      }
    }else if(u<.82){
      // 2) Tall central rebounding ocean water geyser (Worthington jet raining droplets back down)
      float t0=max(0.,age-.06-v2*.10);
      float life=t0/(.92+.72*v1);
      if(age>.06 && life<1.){
        float spread=.30+v1*2.1;
        horiz=radial*(spread*(.28+.92*life));
        float jetSpeed=10.2+v2*9.2;
        lift=max(0.,jetSpeed*t0-10.6*t0*t0);
        alpha=smoothstep(0.,.06,life)*(1.-smoothstep(.58,1.,life))*(.76+.22*v1);
        pSize=.20+v2*.28;
      }
    }else{
      // 3) Brief fiery molten ember sparks quenching fast in the sea spray
      isSpark=1.;
      float life=age/(.36+.38*v1);
      if(life<1.){
        horiz=radial*(.45+(7.0+v2*12.0)*age);
        lift=max(0.,(8.0+v1*9.8)*age-14.0*age*age);
        alpha=(1.-life)*(1.-life);
        pSize=.13+v2*.16;
      }
    }

    vec3 loc=normalize(42.*mPos+mRight*horiz.x+mUp*horiz.y)*(42.+lift+.12);
    gl_Position=projectionMatrix*viewMatrix*vec4(loc,1.);
    gl_PointSize=pixel*pSize*(alpha>.005?1.:0.);
  }`

const splashFrag = /*glsl*/`
  uniform vec3 sunColor;
  uniform vec3 skyHorizon;
  uniform vec3 foamColor;
  varying float alpha;
  varying float isSpark;
  varying float shimmer;
  void main(){
    if(alpha<=.005)discard;
    float d=length(gl_PointCoord-.5);
    if(d>.5)discard;
    float soft=pow(1.-smoothstep(.04,.5,d), isSpark>.5 ? 1.5 : 1.7);
    vec3 waterCol=mix(mix(skyHorizon,foamColor,.74),sunColor*1.15,shimmer*.38);
    vec3 sparkCol=vec3(2.6,1.25,.28);
    vec3 col=isSpark>.5 ? sparkCol : waterCol;
    gl_FragColor=vec4(col,clamp(alpha*soft,0.,1.));
  }`

function makeFireGlowTexture() {
  const size = 128
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = size
  const ctx = canvas.getContext('2d')
  const grad = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2)
  grad.addColorStop(0.0, 'rgba(255, 252, 225, 1.0)')
  grad.addColorStop(0.22, 'rgba(255, 165, 52, 0.88)')
  grad.addColorStop(0.50, 'rgba(255, 68, 12, 0.34)')
  grad.addColorStop(1.0, 'rgba(140, 10, 0, 0.0)')
  ctx.fillStyle = grad
  ctx.fillRect(0, 0, size, size)
  const tex = new T.CanvasTexture(canvas)
  tex.needsUpdate = true
  return tex
}

const vn = new T.Vector3(), ve = new T.Vector3(), vf = new T.Vector3()
const vEntry = new T.Vector3(), vFall = new T.Vector3(), vPos = new T.Vector3()
const vSideA = new T.Vector3(), vSideB = new T.Vector3(), vQuat = new T.Quaternion()
const zNeg = new T.Vector3(0, 0, -1)

export class Meteors {
  constructor(scene, waterPass, uniforms, mobile = false) {
    this.glowTex = makeFireGlowTexture()
    const fireCount = mobile ? 96 : FIRE_TRAIL_PARTICLES
    const splashCount = mobile ? 180 : SPLASH_PARTICLES
    const rockGeo = buildMeteorRockGeo()
    const tailGeo = new T.ConeGeometry(1.02, 16.5, mobile ? 10 : 14, mobile ? 6 : 10, true)
    // Rotate +PI/2 so wide base (uv.y = 0) hugs the meteor head and pointy tip (uv.y = 1) tapers along +Z tail!
    tailGeo.rotateX(Math.PI / 2)
    tailGeo.translate(0, 0, 8.2)

    const markerGeo = new T.PlaneGeometry(2, 2, 8, 8)
    const craterGeo = new T.PlaneGeometry(2, 2, 8, 8)

    this.slots = []
    this.reflectorMeshes = []
    // Pre-allocated zero-GC dynamic light pool
    this.lightPool = Array.from({ length: MAX_METEORS }, () => ({
      x: 0, y: 0, z: 0, radius: 12, r: 1, g: 0.45, b: 0.08, intensity: 0, priority: 0,
    }))
    this.activeLightCount = 0

    for (let i = 0; i < MAX_METEORS; i++) {
      // 1) Molten core + sleek fiery plasma cone + tight fiery aura
      const meteorGroup = new T.Group()
      meteorGroup.visible = false

      const coreMesh = new T.Mesh(
        rockGeo,
        new T.ShaderMaterial({
          uniforms: { t: uniforms.t, swell: uniforms.swell },
          vertexShader: meteorCoreVert,
          fragmentShader: meteorCoreFrag,
        })
      )
      const tailMesh = new T.Mesh(
        tailGeo,
        new T.ShaderMaterial({
          uniforms: { t: uniforms.t, swell: uniforms.swell },
          vertexShader: fireTailVert,
          fragmentShader: fireTailFrag,
          transparent: true,
          depthWrite: false,
          blending: T.AdditiveBlending,
          side: T.DoubleSide,
        })
      )
      const halo = new T.Sprite(new T.SpriteMaterial({
        map: this.glowTex,
        color: 0xffa63a,
        transparent: true,
        blending: T.AdditiveBlending,
        depthWrite: false,
      }))
      halo.scale.set(5.4, 5.4, 1)

      meteorGroup.add(coreMesh, tailMesh, halo)
      scene.add(meteorGroup)
      this.reflectorMeshes.push(coreMesh)

      // 2) Streaming 3D Blazing Fire & Ember Trail Particles
      const ftGeo = new T.BufferGeometry()
      const ftSeed = Float32Array.from({ length: fireCount * 4 }, () => Math.random())
      ftGeo.setAttribute('seed', new T.BufferAttribute(ftSeed, 4))
      ftGeo.setAttribute('position', new T.BufferAttribute(new Float32Array(fireCount * 3), 3))
      const fireTrailUniforms = {
        mHead: { value: new T.Vector3() },
        mAxis: { value: new T.Vector3(0, 1, 0) },
        mSideA: { value: new T.Vector3(1, 0, 0) },
        mSideB: { value: new T.Vector3(0, 0, 1) },
        t: uniforms.t,
        pixel: uniforms.pixel,
      }
      const fireTrailPts = new T.Points(
        ftGeo,
        new T.ShaderMaterial({
          uniforms: fireTrailUniforms,
          vertexShader: fireParticlesVert,
          fragmentShader: fireParticlesFrag,
          transparent: true,
          depthWrite: false,
          blending: T.AdditiveBlending,
        })
      )
      fireTrailPts.frustumCulled = false
      fireTrailPts.renderOrder = 4
      fireTrailPts.visible = false
      scene.add(fireTrailPts)

      // 3) Conformal Ocean Target Warning Reticle
      const markerUniforms = {
        mPos: { value: new T.Vector3() },
        mRight: { value: new T.Vector3() },
        mUp: { value: new T.Vector3() },
        mRadius: { value: 4.5 },
        progress: { value: 0 },
        t: uniforms.t,
      }
      const markerMesh = new T.Mesh(
        markerGeo,
        new T.ShaderMaterial({
          uniforms: markerUniforms,
          vertexShader: markerVert,
          fragmentShader: markerFrag,
          transparent: true,
          depthWrite: false,
          blending: T.AdditiveBlending,
          side: T.DoubleSide,
        })
      )
      markerMesh.frustumCulled = false
      markerMesh.renderOrder = 2
      markerMesh.visible = false
      scene.add(markerMesh)

      // 4) Water Contact Pass Impact Crater & Expanding Shockwave Ring
      const craterUniforms = {
        mPos: { value: new T.Vector3() },
        mRight: { value: new T.Vector3() },
        mUp: { value: new T.Vector3() },
        mScale: { value: 18.0 },
        impactAge: { value: 0 },
        t: uniforms.t,
        swell: uniforms.swell,
      }
      const craterMesh = new T.Mesh(
        craterGeo,
        new T.ShaderMaterial({
          uniforms: craterUniforms,
          vertexShader: craterVert,
          fragmentShader: craterFrag,
          ...contact,
        })
      )
      craterMesh.frustumCulled = false
      craterMesh.visible = false
      waterPass.add(craterMesh)

      // 5) 3D Water Splash Crown + Worthington Geyser + Quenching Ember Sparks
      const spGeo = new T.BufferGeometry()
      const seed = Float32Array.from({ length: splashCount * 4 }, () => Math.random())
      spGeo.setAttribute('seed', new T.BufferAttribute(seed, 4))
      spGeo.setAttribute('position', new T.BufferAttribute(new Float32Array(splashCount * 3), 3))
      const splashUniforms = {
        mPos: { value: new T.Vector3() },
        mRight: { value: new T.Vector3() },
        mUp: { value: new T.Vector3() },
        impactAge: { value: 0 },
        pixel: uniforms.pixel,
        sunColor: uniforms.sunColor,
        skyHorizon: uniforms.skyHorizon,
        foamColor: uniforms.foamColor,
      }
      const splashPts = new T.Points(
        spGeo,
        new T.ShaderMaterial({
          uniforms: splashUniforms,
          vertexShader: splashVert,
          fragmentShader: splashFrag,
          transparent: true,
          depthWrite: false,
        })
      )
      splashPts.frustumCulled = false
      splashPts.renderOrder = 4
      splashPts.visible = false
      scene.add(splashPts)

      this.slots.push({
        meteorGroup,
        coreMesh,
        halo,
        fireTrailPts,
        fireTrailUniforms,
        markerMesh,
        markerUniforms,
        craterMesh,
        craterUniforms,
        splashPts,
        splashUniforms,
      })
    }
  }

  update(game, toView, t) {
    const list = game.meteors || []
    this.activeLightCount = 0

    for (let i = 0; i < MAX_METEORS; i++) {
      const s = this.slots[i]
      if (i >= list.length) {
        s.meteorGroup.visible = false
        s.fireTrailPts.visible = false
        s.markerMesh.visible = false
        s.craterMesh.visible = false
        s.splashPts.visible = false
        continue
      }

      const m = list[i]
      vn.copy(m.n).applyMatrix3(toView).normalize()
      if (vn.z < -0.35) {
        s.meteorGroup.visible = false
        s.fireTrailPts.visible = false
        s.markerMesh.visible = false
        s.craterMesh.visible = false
        s.splashPts.visible = false
        continue
      }

      if (Math.abs(vn.y) < 0.95) ve.set(0, 1, 0)
      else ve.set(1, 0, 0)
      ve.cross(vn).normalize()
      vf.crossVectors(vn, ve).normalize()

      const progress = Math.min(1, Math.max(0, m.age / m.fallTime))

      if (!m.impacted) {
        s.markerMesh.visible = vn.z > 0.02
        s.markerUniforms.mPos.value.copy(vn)
        s.markerUniforms.mRight.value.copy(ve)
        s.markerUniforms.mUp.value.copy(vf)
        s.markerUniforms.mRadius.value = m.radius * 1.28
        s.markerUniforms.progress.value = progress

        vEntry.copy(m.entryDir).applyMatrix3(toView).normalize()
        vPos.copy(vn).multiplyScalar(R).addScaledVector(vEntry, m.altitude)
        s.meteorGroup.visible = true
        s.meteorGroup.position.copy(vPos)
        vFall.copy(vEntry).negate()
        vQuat.setFromUnitVectors(zNeg, vFall)
        s.meteorGroup.quaternion.copy(vQuat)
        s.coreMesh.rotation.set(t * 5.2 + m.id, t * 3.9, 0)
        const flicker = 0.88 + 0.24 * Math.sin(t * 39 + m.id * 4)
        s.meteorGroup.scale.setScalar(0.95 + 0.18 * progress)
        s.halo.scale.setScalar((4.8 + 2.6 * progress) * flicker)

        // Update 3D blazing fire & ember particle trail streaming behind meteor
        if (Math.abs(vEntry.y) < 0.95) vSideA.set(0, 1, 0)
        else vSideA.set(1, 0, 0)
        vSideA.cross(vEntry).normalize()
        vSideB.crossVectors(vEntry, vSideA).normalize()
        s.fireTrailPts.visible = true
        s.fireTrailUniforms.mHead.value.copy(vPos)
        s.fireTrailUniforms.mAxis.value.copy(vEntry)
        s.fireTrailUniforms.mSideA.value.copy(vSideA)
        s.fireTrailUniforms.mSideB.value.copy(vSideB)

        s.craterMesh.visible = false
        s.splashPts.visible = false

        // Export fiery specular-only water reflection light (zero diffuse blotch!)
        const proximity = Math.pow(progress, 1.35)
        const lightAlt = Math.max(2.6, m.altitude * 0.58)
        vPos.copy(vn).multiplyScalar(R).addScaledVector(vEntry, lightAlt)
        const lp = this.lightPool[this.activeLightCount++]
        lp.x = vPos.x; lp.y = vPos.y; lp.z = vPos.z
        lp.radius = 12.5 + 8.5 * (1 - proximity)
        lp.r = 1.0; lp.g = 0.42 + 0.16 * proximity; lp.b = 0.06 + 0.04 * proximity
        lp.intensity = (2.8 + 7.2 * proximity) * flicker
        lp.priority = 10 + proximity
      } else {
        s.meteorGroup.visible = false
        s.fireTrailPts.visible = false
        s.markerMesh.visible = false

        const ia = m.impactAge
        s.craterMesh.visible = vn.z > -0.05 && ia < 3.6
        s.craterUniforms.mPos.value.copy(vn)
        s.craterUniforms.mRight.value.copy(ve)
        s.craterUniforms.mUp.value.copy(vf)
        s.craterUniforms.impactAge.value = ia

        s.splashPts.visible = ia < 2.2
        s.splashUniforms.mPos.value.copy(vn)
        s.splashUniforms.mRight.value.copy(ve)
        s.splashUniforms.mUp.value.copy(vf)
        s.splashUniforms.impactAge.value = ia

        // Cooling molten fire reflection ONLY on the wave facets (no flat flash sprite!)
        if (ia < 1.15) {
          const cool = Math.exp(-ia * 3.1)
          vPos.copy(vn).multiplyScalar(R + 2.8 + ia * 1.4)
          const lp = this.lightPool[this.activeLightCount++]
          lp.x = vPos.x; lp.y = vPos.y; lp.z = vPos.z
          lp.radius = 11.5 + ia * 3.5
          lp.r = 1.0; lp.g = 0.46 * cool + 0.16; lp.b = 0.10 * cool * cool + 0.02
          lp.intensity = 8.5 * cool
          lp.priority = 15 + cool
        }
      }
    }
  }
}
