import * as T from 'three'
import { contact } from './water.js'
import { R, STEP, TRAIL } from './run.js'

const trailVert = /*glsl*/`
  uniform mat3 toView;
  attribute vec3 history;
  varying vec2 wc;
  varying vec3 wake;
  varying float visibleSide;
  void main(){
    vec3 n=toView*normalize(position);
    wc=uv;
    wake=history;
    visibleSide=smoothstep(.03,.31,n.z);
    gl_Position=vec4(n.xy,0.,1.);
  }`

const trailFrag = /*glsl*/`
  varying vec2 wc;
  varying vec3 wake;
  varying float visibleSide;
  uniform sampler2D swell;
  uniform float t;
  uniform float distanceRun;
  uniform float size;
  float bell(float v){return exp(-v*v);}
  void main(){
    float d=wc.y/size;
    float x=wc.x/size;
    float distance=max(0.,d);
    float age=wake.x, slip=wake.y, power=wake.z;

    // World-frame material coordinates so churned foam and diverging wake waves
    // drift and disperse naturally with the ocean instead of sliding like a decal.
    float station=wc.y-distanceRun;
    vec4 chop=texture2D(swell,vec2(wc.x*.068,station*.048)+vec2(.012*t,.038*t));
    vec4 grain=texture2D(swell,vec2(wc.x*.22,station*.16)+vec2(.022*t,.088*t)+chop.rg*.12);
    vec4 spray=texture2D(swell,vec2(wc.x*.48,station*.30)+vec2(.014*t,.165*t)+grain.rg*.12);

    float swirl=.62*(chop.b-.5)+.38*(grain.a-.5)+.24*(spray.b-.5);
    float driftDisp=swirl*min(1.55, .14+distance*.042);
    float r=abs(x+driftDisp);
    float wash=clamp(-sign(x)*slip*1.45,-1.,1.);
    float fade=(1.-smoothstep(.90,3.15,age))*(1.-smoothstep(44.,64.,wc.y));

    // Soft organic diverging Kelvin shoulder waves (blends seamlessly with the real PDE
    // gravity wake & ambient ocean swells — zero rigid "assembled" parallel lines!)
    float wakeWidth=1.18+(.30-.055*power+.035*wash)*distance;
    float edge=r-wakeWidth;
    float band=.72+.042*distance;
    float crest=bell(edge/band);
    float outer=bell((edge-(1.55+distance*.07))/(.78+.04*distance))*smoothstep(1.5,8.0,distance);
    float trough=bell((edge+.85)/(.72+.035*distance));
    float wakeInside=1.-smoothstep(-.45,.85,edge);
    float waveMod=.62+.58*chop.b+.28*grain.a;

    // Crisp frothy white twin outboard motor prop-wash right behind stern,
    // organically broken by ocean turbulence & dissolving smoothly back into turquoise -> deep sea!
    float sternEntry=smoothstep(-.20, .65, d);
    float spreadX=.17+.058*distance;
    float twin=bell((abs(x+.45*driftDisp)-.44)/spreadX);
    float centerStream=bell((x+.40*driftDisp)/(.46+.085*distance));
    float turbulence=clamp(.42+swirl*.95+.58*(grain.b-.5)+.56*(spray.a-.5),0.,1.);
    float frothyBreak=smoothstep(.16,.78,turbulence+.24*spray.b);

    // Bright frothy white right at propellers -> lacy white filaments mid-wake -> pure ocean aft
    float nearMotor=exp(-distance*.21);
    float midMotor=exp(-distance*.105);
    float denseWhite=(twin*(.72+.30*power)+centerStream*(.30+.14*power))*nearMotor*(.52+.62*frothyBreak);
    float trailingLace=(twin*.40+centerStream*.20)*midMotor*smoothstep(.28,.86,turbulence+.20*grain.a);
    float motorFoam=(denseWhite+trailingLace)*sternEntry;

    // Aerated turquoise-white underwater bubbles persist slightly longer, then fade cleanly to sea
    float bubblePlume=(twin*.52+centerStream*.36)*(.58+.52*turbulence)*exp(-distance*.072)*sternEntry;

    // Subtle organic wave height feeding into physical ocean-wake interference
    float elevation=(crest*.58+outer*.26)*waveMod*(.92+.18*wash+.14*power)*exp(-.032*distance);
    elevation+=.10*wakeInside*(.5+.5*cos(1.65*(d+.12*x*x)-t*3.0+swirl*.8))*exp(-.038*distance);

    gl_FragColor=vec4(elevation, motorFoam, bubblePlume, .42*trough+.08*wakeInside)
      *fade*visibleSide*smoothstep(-1.1,.25,d);
  }`

const bowVert = /*glsl*/`
  uniform vec3 boat;
  uniform vec3 forward;
  uniform vec3 right;
  uniform float size;
  varying vec2 p;
  void main(){
    p=position.xy;
    vec3 n=normalize(42.*boat+size*(forward*p.y+right*p.x));
    gl_Position=vec4(n.xy,0.,1.);
  }`

// Zero locked/glued side wave stripes! Strictly soft hull displacement shadow +
// localized luminous white twin-motor boil right at the stern seamlessly feeding the world trail.
const bowFrag = /*glsl*/`
  uniform float boost;
  uniform float t;
  uniform sampler2D swell;
  varying vec2 p;
  void main(){
    vec4 n=texture2D(swell,p*.22+vec2(.015*t,.28*t));
    vec4 f=texture2D(swell,p*.52+vec2(-.024*t,.42*t)+n.rg*.08);

    // Soft organic water cushion immediately around hull bow (no rigid V-lines!)
    float bowCushion=exp(-pow((p.y-1.65)*.82,2.))*exp(-pow(abs(p.x)-.78,2.)*2.4)*(.42+.32*n.b);

    // Frothy white boil directly at the twin stern outboard propellers
    float sternEnv=exp(-pow((p.y+2.95)*.82,2.))*smoothstep(-4.25,-3.35,p.y);
    float props=exp(-pow(abs(p.x)-.42,2.)*6.5)+.32*exp(-p.x*p.x*3.6);
    float motorFoam=sternEnv*props*(.54+.28*boost)*(.55+.62*f.a);
    float motorBubbles=sternEnv*props*(.46+.24*boost)*(.70+.38*n.a);

    // Clean hull waterline shadow directly beneath the boat
    float shadow=1.-smoothstep(.68,1.46,length(vec2(p.x-.12,(p.y+.18)*.36)));
    gl_FragColor=vec4(bowCushion*.28, motorFoam, motorBubbles, shadow*.56);
  }`

const sprayVert = /*glsl*/`
  attribute vec4 seed;
  uniform float size,boost,t,impact,pixel,slip,sprayAmount;
  uniform vec3 boat,forward,right;
  varying float opacity;
  varying float glint;
  void main(){
    float side=seed.y>.5?1.:-1.;
    float outer=clamp(-side*slip*1.9,-.55,1.10);
    float life=fract(seed.x+t*(2.1+1.8*seed.z));
    float reach=life*(.48+seed.w*1.45+boost*.62+.88*outer);
    vec2 p;
    float lift;
    if(seed.x<.72){
      // Primary rooster-tail spray: crisp bright white water jets behind the twin motors
      p=vec2(side*(.34+reach*.46),-2.95-life*(4.4+3.4*boost));
      lift=(1.-life)*life*4.*(.24+seed.w*.62+boost*.62);
      opacity=(.92-life*.78)*(.42+.52*seed.w)*(.58+.45*boost);
    }else{
      // Subtle water droplets kicked off bow chines during carving turns or high speed
      float carve=clamp(abs(slip)*1.5+boost*.55,0.14,1.25);
      p=vec2(side*(.95+reach),1.0-2.2*seed.z-life*(3.2+boost*2.2));
      lift=(1.-life)*life*4.*(.22+seed.w*.58+boost*.35+.42*outer);
      opacity=(.66-life*.58)*(.34+.46*seed.w)*carve*(.48+.32*outer);
    }
    glint=smoothstep(.38,.92,seed.w)*(1.-life*.52);
    if(impact>=0.){
      float ang=seed.x*628.3;
      p=vec2(sin(ang),cos(ang))*(.35+impact*(1.5+seed.y*14.5));
      lift=max(0.,impact*(6.2+seed.z*14.5-19.*impact));
      opacity=(1.-smoothstep(.22,.91,impact))*1.35;
    }
    opacity*=clamp(sprayAmount,0.,2.);
    vec3 location=normalize(42.*boat+(right*p.x+forward*p.y)*size)*(42.+lift*size+.16);
    gl_Position=projectionMatrix*viewMatrix*vec4(location,1.);
    gl_PointSize=pixel*size*(.050+seed.z*.16)*(impact>=0.?2.35:(.84+.24*sprayAmount));
  }`

const sprayFrag = /*glsl*/`
  uniform vec3 sunColor;
  uniform vec3 skyHorizon;
  uniform vec3 foamColor;
  varying float opacity;
  varying float glint;
  void main(){
    float d=length(gl_PointCoord-.5);
    if(d>.5)discard;
    float alpha=opacity*pow(1.-smoothstep(.04,.5,d),1.55);
    vec3 col=mix(mix(skyHorizon,foamColor,.78),sunColor*1.28,glint*.45);
    gl_FragColor=vec4(col,clamp(alpha,0.,1.));
  }`

const p = new T.Vector3(), tangent = p.clone(), side = p.clone()

export class Wake {
  constructor(scene, waterPass, uniforms, mobile = false) {
    this.uniforms = uniforms
    this.steps = mobile ? 6 : 8
    this.trailLen = mobile ? 84 : 112
    const geo = new T.PlaneGeometry(1, 1, this.steps, this.trailLen)
    this.positions = geo.getAttribute('position').setUsage(T.DynamicDrawUsage)
    this.uv = geo.getAttribute('uv').setUsage(T.DynamicDrawUsage)
    this.props = new T.BufferAttribute(new Float32Array(this.positions.count * 3), 3).setUsage(T.DynamicDrawUsage)
    geo.setAttribute('history', this.props)
    this.spine = Array.from({ length: this.trailLen + 1 }, () => new T.Vector3())
    const strip = new T.Mesh(
      geo,
      new T.ShaderMaterial({ uniforms, vertexShader: trailVert, fragmentShader: trailFrag, ...contact })
    )
    const bow = new T.Mesh(
      new T.PlaneGeometry(10, 11, mobile ? 5 : 7, mobile ? 5 : 7),
      new T.ShaderMaterial({ uniforms, vertexShader: bowVert, fragmentShader: bowFrag, ...contact })
    )
    bow.frustumCulled = strip.frustumCulled = false
    waterPass.add(strip, bow)

    const count = mobile ? 360 : 740
    const sprayGeo = new T.BufferGeometry()
    const seed = Float32Array.from({ length: count * 4 }, () => Math.random())
    sprayGeo.setAttribute('seed', new T.BufferAttribute(seed, 4))
    sprayGeo.setAttribute('position', new T.BufferAttribute(new Float32Array(count * 3), 3))
    const splash = new T.Points(
      sprayGeo,
      new T.ShaderMaterial({
        uniforms,
        vertexShader: sprayVert,
        fragmentShader: sprayFrag,
        transparent: true,
        depthWrite: false,
      })
    )
    splash.frustumCulled = false
    splash.renderOrder = 3
    scene.add(splash)
  }

  update(game, scale, visualHeading = game.heading) {
    const { track, angle, bearing } = game
    const u = this.uniforms
    u.slip.value = angle - bearing
    u.size.value = scale
    u.distanceRun.value = game.demo ? u.t.value * 11.5 : game.distance
    // Anchor spine smoothly from stern into world-space boat trajectory so wake
    // curves organically behind the boat with zero seam or glued-on side separation!
    const back = 2.95 * scale, spine = this.spine, len = this.trailLen, steps = this.steps
    spine[0].copy(game.n).multiplyScalar(R).addScaledVector(visualHeading, -back + 1.15 * scale)
    for (let i = 1; i <= len; i++) {
      const row = track.history[(track.head - i + 1 + TRAIL) % TRAIL]
      const hVec = i === 1 ? visualHeading : row.hull
      spine[i].copy(row.n).multiplyScalar(R).addScaledVector(hVec, -back)
    }
    let index = 0
    for (let i = 0; i <= len; i++) {
      const row = track.history[(track.head - Math.max(0, i - 1) + TRAIL) % TRAIL]
      const d = i === 0 ? -1.15 * scale : (i - 1) * STEP + track.gap
      const age = Math.max(0, game.time - row.time)
      tangent.subVectors(spine[Math.max(0, i - 3)], spine[Math.min(len, i + 3)])
      side.crossVectors(tangent, spine[i]).normalize()
      const width = scale * 4.6 + Math.max(0, d) * 0.56
      for (let j = 0; j <= steps; j++) {
        const w = (2 * j / steps - 1) * width
        p.copy(spine[i]).addScaledVector(side, w)
        this.positions.setXYZ(index, p.x, p.y, p.z)
        this.props.setXYZ(index, age, row.slip, row.boost)
        this.uv.setXY(index++, w, d)
      }
    }
    this.props.needsUpdate = this.positions.needsUpdate = this.uv.needsUpdate = true
  }
}
