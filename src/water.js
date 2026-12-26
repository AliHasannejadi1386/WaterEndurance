import * as T from 'three'
import { R } from './run.js'
import { PATCH } from './waves.js'
import { gravityGLSL } from './gravity.js'

export const MAX_DYN_LIGHTS = 8

export const contact = {
  transparent: true,
  depthWrite: false,
  depthTest: false,
  side: T.DoubleSide,
  forceSinglePass: true,
  blending: T.CustomBlending,
  blendSrc: T.OneFactor,
  blendDst: T.OneFactor,
}

export function seaTexture(array, n, mips) {
  const map = new T.DataTexture(new Uint8Array(array.buffer), n, n, T.RGBAFormat)
  map.wrapS = map.wrapT = T.RepeatWrapping
  map.generateMipmaps = mips
  map.minFilter = mips ? T.LinearMipmapLinearFilter : T.LinearFilter
  map.magFilter = T.LinearFilter
  map.needsUpdate = true
  return map
}

const common = /*glsl*/`
  uniform sampler2D interaction;
  uniform mat3 toGlobe;
  uniform mat3 toView;
  uniform float t;
  uniform float swellScale;
  uniform float interactionStrength;
  const float R=${R.toFixed(1)};
  const float baseTile=${PATCH.toFixed(1)};
  varying vec3 globe;
  varying vec3 sampleAt;
  varying float altitude;

  vec3 weight(vec3 p){
    vec3 a=p*p;
    return normalize(a*a);
  }
  vec3 oceanField(sampler2D source, vec3 point, vec3 w, out vec2 extra){
    float invTile=1./(baseTile*max(.45,swellScale));
    vec3 p=point*R;
    vec3 outVec=vec3(0.);
    extra=vec2(0.);
    if(w.x>.025){
      vec4 x=texture2D(source,(p.zy+vec2(11.7,-5.3))*invTile)*255.-128.;
      outVec+=vec3(0.,x.g,x.r)*w.x;
      extra+=x.ba*w.x;
    }
    if(w.y>.025){
      vec4 y=texture2D(source,(p.xz+vec2(4.4,13.9))*invTile)*255.-128.;
      outVec+=vec3(y.r,0.,y.g)*w.y;
      extra+=y.ba*w.y;
    }
    if(w.z>.025){
      vec4 z=texture2D(source,p.xy*invTile)*255.-128.;
      outVec+=vec3(z.r,z.g,0.)*w.z;
      extra+=z.ba*w.z;
    }
    extra/=vec2(135.,92.);
    return outVec;
  }
`

const seaVert = common + gravityGLSL + /*glsl*/`
  uniform sampler2D displacement;
  uniform vec3 boat;
  uniform vec3 forward;
  uniform vec3 right;
  uniform float size;
  uniform float boatHeave;
  void main(){
    vec2 a=position.xy;
    vec3 radial=vec3(sin(a.x),cos(a.x)*sin(a.y),cos(a.x)*cos(a.y));
    sampleAt=toGlobe*radial;
    vec2 data;
    vec3 drift=oceanField(displacement,sampleAt,weight(sampleAt),data)/148.;
    globe=toView*normalize(R*sampleAt+drift);
    vec3 g=normalize(globe);
    vec4 field=texture2D(interaction,.5+.5*g.xy);
    float dynWake=interactionStrength>.01 ? wakeElevation(g)*interactionStrength : 0.;
    altitude=data.y+(.64*field.r-.22*field.a)*interactionStrength+dynWake*.98;

    // Physical watertight hull displacement pocket: smoothly pushes the ocean mesh
    // down below the speedboat keel/cockpit so water NEVER clips inside the boat,
    // even in extreme 2.30x storm waves, while staying flush along the outer hull!
    float s=max(.5,size);
    vec3 dHull=(g-boat)*(R/s);
    if(dot(dHull,dHull)<20.){
      float hAlong=dot(dHull,forward);
      float hAcross=dot(dHull,right);
      float bowWidth=mix(0.96, 0.22, smoothstep(0.30, 3.05, hAlong));
      float insideX=1.-smoothstep(0.55, 1.12, abs(hAcross)/max(0.18, bowWidth));
      float insideY=smoothstep(-3.25, -2.35, hAlong)*(1.-smoothstep(2.15, 3.15, hAlong));
      float pocket=insideX*insideY;
      float keelFloor=boatHeave - 1.15*s;
      altitude=mix(altitude, min(altitude, keelFloor), pocket);
    }

    gl_Position=projectionMatrix*viewMatrix*vec4(g*(R+altitude),1.);
  }`

const seaFrag = common + gravityGLSL + /*glsl*/`
  uniform sampler2D seaNormal;
  uniform sampler2D mirror;
  uniform sampler2D swell;
  uniform vec2 texel;
  uniform float resolution;
  uniform float waterDetail; // 0=Low, 1=Medium, 2=High, 3=Ultra

  uniform vec3 sunDir;
  uniform vec3 sunColor;
  uniform vec3 deepColor;
  uniform vec3 shallowColor;
  uniform vec3 sssColor;
  uniform vec3 absorption;
  uniform vec3 skyZenith;
  uniform vec3 skyHorizon;
  uniform vec3 foamColor;
  uniform vec2 windVec;
  uniform float windStrength;
  uniform float sunGlint;
  uniform float reflectionStrength;
  uniform float surfaceRoughness;
  uniform float clarity;
  uniform float sssIntensity;
  uniform float foamAmount;
  uniform float causticsIntensity;
  uniform float exposure;

  uniform int dynLightCount;
  uniform vec4 dynLightPos[${MAX_DYN_LIGHTS}];
  uniform vec4 dynLightCol[${MAX_DYN_LIGHTS}];

  vec3 ripples(vec3 p, vec3 w, vec2 flow, out vec2 features){
    vec3 outVec=vec3(0.);
    features=vec2(0.);
    if(w.x>.025){
      vec4 x=texture2D(swell,p.zy+flow)-.5;
      outVec+=vec3(0.,-x.g,x.r)*w.x;
      features+=x.ba*w.x;
    }
    if(w.y>.025){
      vec4 y=texture2D(swell,p.xz+flow)-.5;
      outVec+=vec3(y.r,0.,-y.g)*w.y;
      features+=y.ba*w.y;
    }
    if(w.z>.025){
      vec4 z=texture2D(swell,p.xy+flow)-.5;
      outVec+=vec3(z.r,-z.g,0.)*w.z;
      features+=z.ba*w.z;
    }
    return outVec;
  }

  vec3 microGlint(vec3 p, vec3 w, vec2 flow, out vec2 feat){
    if(w.z>=w.x && w.z>=w.y){
      vec4 s=texture2D(swell,p.xy+flow)-.5;
      feat=s.ba;
      return vec3(s.r,-s.g,0.);
    }
    if(w.y>=w.x){
      vec4 s=texture2D(swell,p.xz+flow)-.5;
      feat=s.ba;
      return vec3(s.r,0.,-s.g);
    }
    vec4 s=texture2D(swell,p.zy+flow)-.5;
    feat=s.ba;
    return vec3(0.,-s.g,s.r);
  }

  float fresnelWater(float cosTheta){
    float x=1.-cosTheta;
    float x2=x*x;
    return .0204+.9796*(x2*x2*x);
  }

  float ggxSpec(vec3 l, vec3 v, vec3 n, float nv, float roughness){
    vec3 h=normalize(l+v);
    float nl=max(0.,dot(n,l));
    float nh=max(0.,dot(n,h));
    if(nl<=0.||nh<=0.)return 0.;
    float a=max(.010,roughness*roughness);
    float a2=a*a;
    float d=nh*nh*(a2-1.)+1.;
    float ndf=a2/(3.141593*d*d);
    float vis=.5/max(.006,mix(2.*nl*nv,nl+nv,a));
    return ndf*vis*fresnelWater(max(0.,dot(h,v)))*nl;
  }

  vec3 sampleSky(vec3 refDir, vec3 localUp, vec3 key, float sunSide){
    float upness=clamp(dot(refDir,localUp),0.,1.);
    vec3 refHoriz=refDir-localUp*dot(refDir,localUp);
    vec3 keyHoriz=key-localUp*dot(key,localUp);
    float sunAz=pow(max(0.,dot(normalize(refHoriz+vec3(1e-4)),normalize(keyHoriz+vec3(1e-4)))),2.0);
    float horizonCurve=pow(1.-upness,3.1);
    vec3 horizonLit=mix(skyZenith*1.25+skyHorizon*.28, skyHorizon, .45+.55*sunSide*(.45+.55*sunAz));
    vec3 sky=mix(skyZenith*(.52+.58*sunSide), horizonLit, horizonCurve);

    vec3 skyPt=refDir/(upness+.35);
    vec4 cloudTex=texture2D(swell,skyPt.xy*.22+t*windVec*.0045);
    float cloudVal=cloudTex.b*.65+cloudTex.a*.42;
    if(waterDetail>1.5){
      // Dual-layer sculpted cumulus & cirrus cloud reflection on High/Ultra
      vec4 cloudTex2=texture2D(swell,skyPt.xy*.54-t*windVec*.007+cloudTex.rg*.08);
      cloudVal=cloudVal*.62 + (cloudTex2.a*.55+cloudTex2.b*.45)*.52;
    }
    float cloudMask=smoothstep(.48,.86,cloudVal)*smoothstep(.06,.45,upness)*(.45+.55*sunSide);
    sky=mix(sky, mix(skyHorizon*1.06,sunColor*1.22,.44), cloudMask*.24);

    float sunAlign=max(0.,dot(refDir,key));
    float sa2=sunAlign*sunAlign;
    sky+=sunColor*(.28*(sa2*sa2*sunAlign)+.95*pow(sunAlign,42.));
    return sky;
  }

  vec3 aces(vec3 x){
    const float a=2.51, b=0.03, c=2.43, d=0.59, e=0.14;
    return clamp((x*(a*x+b))/(x*(c*x+d)+e),0.,1.);
  }

  void main(){
    vec3 g=normalize(globe);
    vec3 fragPos=g*(R+altitude);
    vec3 eye=normalize(cameraPosition-fragPos);
    float facing=max(0.,dot(eye,g));
    vec3 p=normalize(sampleAt), w=weight(p);

    // 5-Octave Multi-Scale Photographic Wave Cascade
    vec2 wave;
    vec3 fftGrad=oceanField(seaNormal,p,w,wave)/165.;

    vec2 windFlow=windVec*t;
    vec2 crossFlow=vec2(-windVec.y,windVec.x)*t;
    vec2 fMed, fShort, fCap, fGlint;
    vec3 qBase=p*(R/(18.5*max(.55,swellScale)));
    vec3 medWave=ripples(qBase, w, windFlow*.032+vec2(.008,-.011)*t, fMed);

    vec3 qCross=vec3(
      qBase.x*.78-qBase.y*.62,
      qBase.x*.62+qBase.y*.78,
      qBase.z
    )*2.45+.055*medWave;
    vec3 shortChop=ripples(qCross, w, crossFlow*.058-windFlow*.021, fShort);

    float detailFade=smoothstep(.10,.52,facing);
    float glintFade=smoothstep(.16,.60,facing);
    float windAmp=mix(.12,1.0,clamp(windStrength,0.,2.)*.62);

    vec3 capillary=vec3(0.);
    fCap=vec2(0.);
    if(detailFade>.01){
      vec3 qCap=qBase.yzx*6.6+.085*medWave.yzx+.05*shortChop.yzx;
      capillary=ripples(qCap, w.yzx, -windFlow*.095+crossFlow*.044, fCap).zxy;
    }

    vec3 microFacet=vec3(0.);
    fGlint=vec2(0.);
    if(glintFade>.01 && (waterDetail>.5 || facing>.32)){
      vec3 qGlint=qBase.zxy*13.5+.10*shortChop.zxy;
      // Ultra uses full triplanar micro-glint for zero-seam razor-sharp 4K sun sparkle
      if(waterDetail>2.5){
        microFacet=ripples(qGlint, w.zxy, windFlow*.145+crossFlow*.072, fGlint).yzx;
      } else {
        microFacet=microGlint(qGlint, w.zxy, windFlow*.145+crossFlow*.072, fGlint).yzx;
      }
    }

    vec3 worldSlope=fftGrad
      +medWave*(.30*windAmp)
      +shortChop*(.28*windAmp*(.55+.45*detailFade))
      +capillary*(.26*windAmp*detailFade);
    vec3 specSlopeAdd=capillary*(.16*windAmp*detailFade)+microFacet*(.25*windAmp*glintFade);

    // Physical wave superposition: blend ambient ocean swells with boat/meteor PDE gravity waves
    // and shore/contact elevation so boat wakes naturally merge and interfere with ocean waves!
    vec2 st=.5+.5*g.xy;
    vec4 cMap=texture2D(interaction,st);
    vec2 px=vec2(texel.x,0.), py=px.yx;
    vec4 cx=texture2D(interaction,st+px)-cMap;
    vec4 cy=texture2D(interaction,st+py)-cMap;
    vec2 dh=(.66*vec2(cx.r,cy.r)-.22*vec2(cx.a,cy.a))/(1.85*R*texel.x);
    float pdeHeight=0.;
    vec3 pdeSlope=vec3(0.);
    if(interactionStrength>.01){
      pdeSlope=wakeSample(g,pdeHeight)*1.72;
      pdeHeight*=interactionStrength;
    }

    // Nonlinear wave-wave interaction: ambient ocean slopes refract & warp boat wake normals
    vec3 wakeSlopeTotal=(vec3(dh,0.)+pdeSlope)*interactionStrength;
    float wakeSlopeMag=length(wakeSlopeTotal);
    vec3 totalSlope=toView*worldSlope + wakeSlopeTotal*(.86+.26*clamp(wave.y+.4,0.,1.4));
    vec3 n=normalize(g-totalSlope+g*dot(totalSlope,g));
    vec3 totalSpecSlope=totalSlope+toView*specSlopeAdd;
    vec3 nSpec=normalize(g-totalSpecSlope+g*dot(totalSpecSlope,g));

    float nv=clamp(dot(n,eye),.04,1.);
    float nvSpec=clamp(dot(nSpec,eye),.04,1.);

    vec3 reflected=reflect(-eye,n);
    vec3 refracted=refract(-eye,n,1./1.333);
    float transAngle=max(.42,-dot(refracted,g));
    float F=fresnelWater(nv);

    vec2 refractShift=(refracted.xy+g.xy*transAngle)*.032;
    vec4 under=texture2D(interaction,st+refractShift);
    // Aerated underwater bubbles (prop-wash & meteor plumes) gradually fade back into deep water
    float shoal=clamp(.70*under.b+.40*cMap.b,0.,1.);
    float castShadow=1.-.70*clamp(under.a,0.,1.);

    vec3 key=sunDir;
    float sunSide=smoothstep(-.38,.58,dot(g,key));
    float sunWrap=clamp(dot(g,key)*.70+.36,0.,1.);
    float nl=max(0.,dot(n,key));

    // Constructive interference: when boat PDE wake crests meet ocean crests, steepness peaks & breaks!
    float wakeCrest=max(0.,pdeHeight*1.55)+cMap.r*.52;
    float interferenceBoost=wakeCrest*(.52+.68*smoothstep(-.25,.85,wave.y+.30*fMed.y));
    float crest=clamp(.42+wave.y*1.02+.28*fMed.y+.22*fShort.y+interferenceBoost*.55,0.,1.55);
    float chop=clamp(wave.x*1.02+fMed.y*.32+fShort.x*.28+wakeSlopeMag*.45,-.6,1.55);

    float opticalDepth=mix(15.0/max(.22,clarity), .85, shoal)/transAngle;
    vec3 transmission=exp(-absorption*opticalDepth);

    vec3 skyIrrad=mix(skyZenith,skyHorizon,.42)*(.55+.45*sunSide);
    vec3 neutralSun=mix(vec3(1.),sunColor,.42);
    vec3 waterLit=skyIrrad*.56 + neutralSun*(.36*sunWrap+.34*nl);
    vec3 body=deepColor*waterLit*(1.-transmission*.48);

    float backLight=pow(clamp(dot(eye,normalize(-key+n*.44)),0.,1.),3.2);
    float crestMask=smoothstep(.52,1.15,crest)*(.35+.65*max(0.,chop));
    float sssTerm=(backLight*1.08 + nl*.40)*crestMask*sssIntensity*sunSide;
    body+=sssColor*mix(skyHorizon,sunColor,.55)*sssTerm;

    float c1=1.-abs(fMed.y*2.45);
    float c2=1.-abs(fShort.y*2.45);
    float caust=pow(clamp(c1*c2*1.48,0.,1.),3.2)*causticsIntensity*(.35+.65*sunSide);
    if(waterDetail>1.5){
      float c3=1.-abs(fCap.y*2.3);
      caust=mix(caust, caust*(.72+.58*c3), .45);
    }

    // Underwater aerated turquoise-white bubble layer (bridges white surface foam back to ocean blue!)
    vec3 underColor=mix(shallowColor,vec3(.78,.94,.98),clamp(shoal*.45,0.,.48))*(.64+.56*sunWrap+.48*caust*neutralSun);
    body=mix(body, underColor, clamp(shoal*(.44+.56*transmission.g),0.,0.92));
    body+=shallowColor*neutralSun*caust*.065*clamp(clarity-.5,0.,1.4)*transmission.g*sunSide;
    body+=sssColor*max(0.,chop)*nl*.18*sssIntensity*sunSide;
    body*=castShadow;

    vec3 skyRef=sampleSky(reflected,g,key,sunSide);
    vec4 objRef=vec4(0.);
    if(reflectionStrength>.01){
      vec2 refUV=clamp(gl_FragCoord.xy/resolution-.032*totalSlope.xy, vec2(.002), vec2(.998));
      objRef=texture2D(mirror,refUV);
    }
    vec3 envRef=mix(skyRef, objRef.rgb*1.42, clamp(objRef.a*.95,0.,1.));
    float baseFresnel=clamp(F*reflectionStrength,0.,0.92);
    float objFresnel=clamp(F*reflectionStrength*1.55+.15*reflectionStrength*(1.-surfaceRoughness*.42),0.,0.94);
    float fresnelWeight=mix(baseFresnel,objFresnel,objRef.a);

    float grazingRough=.048*(1.-facing)+.028*cMap.g;
    float glintRough=clamp(mix(.026,.19,surfaceRoughness)+grazingRough,.022,.42);
    float broadRough=clamp(mix(.12,.34,surfaceRoughness)+grazingRough*.7,.10,.62);
    float sparkle=ggxSpec(key,eye,nSpec,nvSpec,glintRough)*2.15;
    float sheen=ggxSpec(key,eye,n,nv,broadRough)*.28;
    float glintGate=smoothstep(-.22,.26,dot(key,g));
    vec3 specular=sunColor*(sparkle+sheen)*sunGlint*castShadow*glintGate;

    vec3 sea=mix(body, envRef, fresnelWeight) + specular;
    sea+=shallowColor*neutralSun*(.10+.24*nl)*clamp(wakeCrest*.65,0.,1.)*interactionStrength;

    // Luminous crisp white sea foam:
    // 1) Motor prop-wash & island surf (starts dense bright white, breaks into lace & dissolves back to sea)
    // 2) Physically breaking wave crests (where ocean swells + boat wakes constructively steepen & break!)
    float wakeAir=clamp(cMap.g*1.16*mix(.50,1.35,foamAmount*.55),0.,1.45);
    float laceA=fCap.x*.52+fShort.y*.36+fGlint.x*.24;
    float laceB=fCap.y*.48+fMed.x*.34+fGlint.y*.22;
    float cellular=smoothstep(-.18,.44,laceA+.35*laceB);
    float denseCore=smoothstep(.68,1.22,wakeAir);
    float wakeFoam=clamp(denseCore*.86 + smoothstep(.18,.68,wakeAir+laceA*.52)*smoothstep(.03,.26,wakeAir)*.84, 0., 1.);
    float fineBubbles=wakeAir*.24*(.62+.38*cellular);

    // Natural physical whitecaps on steep breaking ocean crests & boat-wave interference peaks!
    float capThresh=mix(.74,.34,clamp(foamAmount*.52,0.,1.));
    float breakingWave=smoothstep(capThresh,capThresh+.30,chop+.24*fShort.y+.18*fCap.x)
                      *smoothstep(.48,.96,crest)*clamp(foamAmount*.88,0.,1.55);
    // Crisp white spilling crest where steep boat wake collides with an ocean wave crest
    float wakeBreak=smoothstep(.46,.98,wakeSlopeMag*.85+interferenceBoost*.95+laceA*.35)
                   *smoothstep(.24,.68,interferenceBoost)*clamp(foamAmount*.85,0.,1.35);

    float foamMask=clamp(fineBubbles+wakeFoam*.92+breakingWave*.88+wakeBreak*.82,0.,1.);
    // Pure luminous sunlit white sea foam (crisp bright white when dense/breaking, never murky!)
    vec3 foamBase=mix(foamColor, vec3(1.0, 1.0, 1.0), .45 + .40*max(denseCore, breakingWave));
    vec3 foamLit=foamBase*(skyIrrad*.52 + sunColor*(.38*sunWrap+.72*nl) + vec3(.14))*mix(.78,1.,castShadow);
    foamLit*=.88+.22*cellular;
    sea=mix(sea, foamLit, foamMask);

    // STRICTLY WAVE-FACET SPECULAR REFLECTIONS ONLY FOR DYNAMIC LIGHTS (Red Beacons, Boat Lights & Fiery Meteors)
    float dynRefScale=.58+.45*clamp(reflectionStrength,0.,1.6);
    float dynRoughFine=clamp(mix(.046,.18,surfaceRoughness),.040,.27);
    float dynRoughGlow=clamp(mix(.13,.30,surfaceRoughness),.11,.40);
    for(int i=0;i<${MAX_DYN_LIGHTS};i++){
      if(i>=dynLightCount)break;
      vec4 lp=dynLightPos[i];
      vec4 lc=dynLightCol[i];
      vec3 toL=lp.xyz-fragPos;
      float d2=dot(toL,toL);
      float rad=max(1.0,lp.w);
      float atten=lc.a/(1.+d2/(rad*rad));
      if(atten<.005)continue;
      float d=sqrt(d2);
      vec3 ld=toL/max(d,1e-4);
      float above=smoothstep(-.12,.22,dot(ld,g));
      if(above<=.001)continue;
      float dSpec=ggxSpec(ld,eye,nSpec,nvSpec,dynRoughFine)*5.8
                 +ggxSpec(ld,eye,n,nv,dynRoughGlow)*.82;
      sea+=lc.rgb*dSpec*dynRefScale*atten*above;
    }

    float limb=pow(1.-facing,4.6)*(.25+.75*sunSide);
    sea+=skyHorizon*limb*.22*clamp(reflectionStrength*.75,0.,1.2);

    sea=aces(max(sea,vec3(0.))*exposure);
    gl_FragColor=vec4(sea,1.);
    #include <colorspace_fragment>
  }`

export function ocean(uniforms, segs = 196, gravityDefines = {}) {
  const mesh = new T.Mesh(
    new T.PlaneGeometry(Math.PI, Math.PI, segs, segs),
    new T.ShaderMaterial({
      uniforms,
      defines: gravityDefines,
      vertexShader: seaVert,
      fragmentShader: seaFrag,
    })
  )
  mesh.frustumCulled = false
  mesh.renderOrder = -2
  return mesh
}
