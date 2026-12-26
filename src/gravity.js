import * as T from 'three'
import { R } from './run.js'

const width = 1.65
const MAX_IMPULSES = 10

const stepVert = /*glsl*/`
  varying vec2 coord;
  void main(){
    coord=uv;
    gl_Position=vec4(position.xy,0.,1.);
  }`

const stepFrag = /*glsl*/`
  uniform sampler2D previous,interaction;
  uniform mat3 toOld,toEye;
  uniform vec3 hull,ahead,beam;
  uniform float seconds,cell,engine,drift,strength,demoMode,t;
  uniform bool cleared,shift;
  uniform int impulseCount;
  uniform vec4 impulses[${MAX_IMPULSES}];
  uniform float impulseRadius[${MAX_IMPULSES}];
  varying vec2 coord;
  const float R=${R.toFixed(1)};
  const float extent=${width.toFixed(1)};

  vec2 state(vec2 p){
    vec2 sampleValue=texture2D(previous,p).rg;
    #ifdef PACKED
      return (sampleValue*255.-128.)*vec2(.0095,.105);
    #else
      return sampleValue;
    #endif
  }

  void main(){
    vec2 xy=(coord-.5)*extent;
    float q=1.+dot(xy,xy);
    vec3 n=vec3(2.*xy,2.-q)/q;
    vec2 uv=coord;
    if(shift){
      vec3 old=toOld*n;
      uv=.5+old.xy/(extent*max(.02,1.+old.z));
    }
    vec2 dx=vec2(cell,0.),dy=dx.yx;
    vec2 v=state(uv);
    float lap=state(uv+dx).r+state(uv-dx).r+state(uv+dy).r+state(uv-dy).r-4.*v.r;
    float metric=q/(cell*extent*2.*R);
    float d=distance(uv,vec2(.5));
    float edge=1.-smoothstep(.405,.49,d);
    if(cleared){v=vec2(0.);lap=0.;}

    vec3 delta=(n-hull)*R;
    float along=dot(delta,ahead);
    float across=dot(delta,beam);
    float force=0.;
    if(dot(delta,delta)<68.){
      // Smooth physical hull displacement in world space (Kelvin diverging + transverse wave train!)
      float a=(along+.38)*.48;
      float b=across/(.96-.10*clamp(along,-2.2,2.2));
      float u=a*a+b*b;
      float turnPush=1.-clamp(b*drift*1.05,-.55,.65);
      float basePower=mix(84.+engine*48., 34.*(0.85+0.25*sin(t*5.0)), demoMode);
      force+=(u-1.)*exp(-u)*basePower*turnPush;
      // Twin stern outboard thrust wave ripples
      float e=along+3.10;
      float l=abs(across)-.46;
      float jetPulse=.82+.30*sin(t*20.-along*2.0);
      force+=(engine*1.35+.65)*exp(-1.45*(e*e+2.6*l*l))*26.*jetPulse*(1.-.55*demoMode);
      // Outer carving chine wave when banking sharply (detaches naturally in world PDE!)
      float outerSide=across+sign(drift+1e-4)*1.05;
      float chine=exp(-((along+.2)*(along+.2)*.48 + outerSide*outerSide*1.45));
      force+=abs(drift)*chine*42.*(1.-demoMode);
    }

    for(int i=0;i<${MAX_IMPULSES};i++){
      if(i>=impulseCount)break;
      vec4 imp=impulses[i];
      vec3 idelta=(n-imp.xyz)*R;
      float dist2=dot(idelta,idelta);
      float rad=max(1.2,impulseRadius[i]);
      if(dist2<rad*rad*7.5){
        float u=dist2/(rad*rad);
        force+=imp.w*(1.-u)*exp(-u);
      }
    }
    force*=strength;

    vec3 view=toEye*n;
    float iceMask=texture2D(interaction,.5+.5*view.xy).a;
    float water=1.-smoothstep(.72,.98,iceMask)*smoothstep(.12,.40,view.z);
    const float speed2=32.;
    v.y+=(speed2*metric*metric*lap+force)*seconds;
    v.y*=exp(-seconds*(1.35+(1.-water)*26.));
    v.x+=v.y*seconds;
    v*=edge*mix(.52,1.,water);
    v=clamp(v,vec2(-1.12,-12.),vec2(1.12,12.));
    #ifdef PACKED
      v=(v/vec2(.0095,.105)+128.)/255.;
    #endif
    gl_FragColor=vec4(v,0.,1.);
  }`

// Unified 3-tap forward difference sampler (saves 2 texture fetches/pixel over separate height + 4-tap slope!)
export const gravityGLSL = /*glsl*/`
  uniform sampler2D wakeSurface;
  uniform mat3 viewToPatch;
  uniform float wakeStep;
  const float wakeExtent=${width.toFixed(1)};
  float waveAt(vec2 uv) {
    float h=texture2D(wakeSurface,uv).r;
    #ifdef PACKED
      h=(h*255.-128.)*.0095;
    #endif
    return h;
  }
  vec2 projectedWake(vec3 n){
    return .5+n.xy/(wakeExtent*max(.25,1.+n.z));
  }
  float wakeElevation(vec3 n){
    vec3 p=viewToPatch*n;
    if(p.z<0.)return 0.;
    vec2 uv=projectedWake(p);
    float edge=1.-smoothstep(.39,.48,distance(uv,vec2(.5)));
    return edge>.001 ? waveAt(uv)*edge : 0.;
  }
  vec3 wakeSample(vec3 n, out float hOut) {
    hOut=0.;
    vec3 p=viewToPatch*n;
    if(p.z<0.)return vec3(0.);
    vec2 uv=projectedWake(p);
    float edge=1.-smoothstep(.39,.48,distance(uv,vec2(.5)));
    if(edge<.001)return vec3(0.);
    vec2 dx=vec2(wakeStep,0.),dy=dx.yx;
    float h0=waveAt(uv);
    hOut=h0*edge;
    vec2 ds=vec2(waveAt(uv+dx)-h0, waveAt(uv+dy)-h0);
    ds/=wakeStep*wakeExtent*R*max(.25,1.+p.z);
    return (vec3(ds,-dot(p.xy,ds)/max(.25,1.+p.z))*viewToPatch)*edge;
  }`

const tmpDir = new T.Vector3()

export class GravityWake {
  constructor(renderer, uniforms, mobile) {
    this.mobile = mobile
    this.maxSteps = mobile ? 1 : 2
    const size = mobile ? 160 : 256
    const half = renderer.extensions.has('EXT_color_buffer_float') || renderer.extensions.has('EXT_color_buffer_half_float')
    this.defines = half ? {} : { PACKED: 1 }
    this.rtOptions = {
      depthBuffer: false,
      stencilBuffer: false,
      type: half ? T.HalfFloatType : T.UnsignedByteType,
      format: half ? T.RGFormat : T.RGBAFormat,
      minFilter: T.LinearFilter,
      magFilter: T.LinearFilter,
    }
    this.size = size
    this.read = new T.WebGLRenderTarget(size, size, this.rtOptions)
    this.write = new T.WebGLRenderTarget(size, size, this.rtOptions)
    this.frame = new T.Matrix3()
    this.inv = new T.Matrix3()
    this.center = new T.Vector3()
    this.last = new T.Vector3()
    this.viewToPatch = new T.Matrix3()
    this.impulseVecs = Array.from({ length: MAX_IMPULSES }, () => new T.Vector4())
    this.impulseRadii = new Float32Array(MAX_IMPULSES).fill(2.0)
    this.events = []

    uniforms.wakeSurface = { value: this.read.texture }
    uniforms.viewToPatch = { value: this.viewToPatch }
    uniforms.wakeStep = { value: 1 / size }
    this.uniforms = uniforms

    this.inputs = {
      previous: { value: null },
      interaction: uniforms.interaction,
      toOld: { value: new T.Matrix3() },
      toEye: { value: new T.Matrix3() },
      hull: { value: new T.Vector3() },
      ahead: { value: new T.Vector3() },
      beam: { value: new T.Vector3() },
      engine: uniforms.boost,
      drift: uniforms.slip,
      cell: uniforms.wakeStep,
      strength: { value: 1.25 },
      demoMode: { value: 1.0 },
      t: uniforms.t,
      seconds: { value: 0 },
      cleared: { value: true },
      shift: { value: false },
      impulseCount: { value: 0 },
      impulses: { value: this.impulseVecs },
      impulseRadius: { value: this.impulseRadii },
    }
    this.pass = new T.Scene()
    const plane = new T.Mesh(
      new T.PlaneGeometry(2, 2),
      new T.ShaderMaterial({
        vertexShader: stepVert,
        fragmentShader: stepFrag,
        uniforms: this.inputs,
        defines: this.defines,
        depthTest: false,
        depthWrite: false,
      })
    )
    plane.frustumCulled = false
    this.pass.add(plane)
    this.lastImpact = -1
    this.seenSpikes = new Set()
    this.seenMeteors = new Set()
  }

  setQuality(size, maxSteps) {
    this.maxSteps = maxSteps
    if (size === this.size) return
    this.size = size
    this.read.dispose()
    this.write.dispose()
    this.read = new T.WebGLRenderTarget(size, size, this.rtOptions)
    this.write = new T.WebGLRenderTarget(size, size, this.rtOptions)
    this.uniforms.wakeStep.value = 1 / size
    this.uniforms.wakeSurface.value = this.read.texture
    this.game = null
  }

  addImpulse(worldDir, power, duration = 0.35, radius = 2.0, delay = 0) {
    this.events.push({ dir: worldDir.clone().normalize(), power, age: -delay, duration, radius })
    if (this.events.length > MAX_IMPULSES * 3) this.events.shift()
  }

  step(renderer, camera, game, dt, impact, interactionStrength = 1.25, hullAhead = game.heading, hullBeam = game.right) {
    const u = this.inputs, shared = this.uniforms
    const fresh = this.game !== game
    this.game = game
    if (fresh) {
      this.events.length = 0
      this.seenSpikes.clear()
      this.seenMeteors.clear()
      this.lastImpact = -1
    }

    if (impact >= 0 && this.lastImpact < 0) {
      this.addImpulse(game.n, -195, 0.28, 2.2)
      this.addImpulse(game.n, 140, 0.52, 2.5, 0.14)
    }
    this.lastImpact = impact

    if (!game.demo && game.rocks) {
      for (const rock of game.rocks) {
        if (rock.spike && rock.rise > 0.04 && !this.seenSpikes.has(rock.id)) {
          this.seenSpikes.add(rock.id)
          this.addImpulse(rock.n, 115, 0.55, 2.2)
        }
      }
    }

    if (game.meteors) {
      for (const m of game.meteors) {
        if (m.impacted && !this.seenMeteors.has(m.id)) {
          this.seenMeteors.add(m.id)
          this.addImpulse(m.n, -310, 0.26, 3.2, 0)
          this.addImpulse(m.n, 290, 0.54, 3.6, 0.16)
          this.addImpulse(m.n, -110, 0.45, 4.2, 0.48)
        }
      }
    }

    const reset = fresh || game.n.dot(this.center) < 0.945
    if (reset) {
      u.toOld.value.copy(this.frame)
      this.frame.copy(shared.toView.value)
      this.inv.copy(this.frame).transpose()
      u.toOld.value.multiply(this.inv)
      this.center.set(0, 0, 1).applyMatrix3(this.inv)
    }
    this.viewToPatch.multiplyMatrices(this.frame, shared.toGlobe.value)

    if (dt <= 0) {
      if (!fresh) return
      dt = 0
    }
    if (interactionStrength < 0.01 && !fresh) return

    let slot = 0
    for (let i = this.events.length - 1; i >= 0; i--) {
      const ev = this.events[i]
      ev.age += dt
      if (ev.age >= ev.duration) {
        this.events.splice(i, 1)
        continue
      }
      if (ev.age < 0) continue
      if (slot < MAX_IMPULSES) {
        const env = Math.sin(Math.PI * ev.age / ev.duration)
        tmpDir.copy(ev.dir).applyMatrix3(this.frame)
        this.impulseVecs[slot].set(tmpDir.x, tmpDir.y, tmpDir.z, ev.power * env)
        this.impulseRadii[slot] = ev.radius
        slot++
      }
    }
    u.impulseCount.value = slot

    u.strength.value = interactionStrength
    u.demoMode.value = game.demo ? 1.0 : 0.0
    u.toEye.value.copy(this.viewToPatch).transpose()
    u.ahead.value.copy(hullAhead).applyMatrix3(this.frame)
    u.beam.value.copy(hullBeam).applyMatrix3(this.frame)
    if (fresh) this.last.copy(game.n)

    const maxSteps = this.maxSteps
    const steps = dt === 0 ? 1 : Math.min(maxSteps, Math.max(1, Math.ceil(dt / 0.022)))
    u.seconds.value = Math.min(0.028, dt / steps)
    for (let i = 0; i < steps; i++) {
      u.hull.value.lerpVectors(this.last, game.n, (i + 0.5) / steps).normalize().applyMatrix3(this.frame)
      u.previous.value = this.read.texture
      u.shift.value = reset && i === 0
      u.cleared.value = fresh && i === 0
      renderer.setRenderTarget(this.write)
      renderer.render(this.pass, camera)
      const temp = this.read
      this.read = this.write
      this.write = temp
    }
    this.last.copy(game.n)
    shared.wakeSurface.value = this.read.texture
  }
}
