import * as T from 'three'

// Secondary reflection pass of boat hull, islands/icebergs, instanced red sea beacons,
// and blazing meteors inverted across the curved waterline.
export function makeReflection(mobile, reflectors, uniforms) {
  const size = mobile ? 224 : 384
  const image = new T.WebGLRenderTarget(size, size, {
    minFilter: T.LinearFilter,
    magFilter: T.LinearFilter,
    stencilBuffer: false,
  })
  const material = new T.ShaderMaterial({
    uniforms: {
      sunDir: uniforms.sunDir,
      sunColor: uniforms.sunColor,
      skyZenith: uniforms.skyZenith,
      skyHorizon: uniforms.skyHorizon,
      islandBiome: uniforms.islandBiome,
      grassTint: uniforms.grassTint,
      rockTint: uniforms.rockTint,
    },
    vertexShader: /*glsl*/`
      uniform vec3 sunDir;
      uniform vec3 sunColor;
      uniform vec3 skyZenith;
      uniform vec3 skyHorizon;
      uniform float islandBiome;
      uniform vec3 grassTint;
      uniform vec3 rockTint;
      varying vec3 tint;
      varying float front;
      void main(){
        vec4 p=vec4(position,1.);
        vec3 nWorld;
        #ifdef USE_INSTANCING
          p=instanceMatrix*p;
          mat3 im=mat3(instanceMatrix);
          nWorld=normalize(im*(normal/vec3(dot(im[0],im[0]),dot(im[1],im[1]),dot(im[2],im[2]))));
          float ndl=max(0.,dot(nWorld,sunDir));
          #if defined(USE_COLOR) || defined(USE_COLOR_ALPHA)
            vec3 bCol=color.rgb;
            float em=(bCol.r>.82 && bCol.b<.25) ? 1.2 : 0.;
            tint=bCol*(mix(skyZenith,skyHorizon,.5)*.58+sunColor*(.32+.95*ndl)+vec3(em));
          #else
            float top=max(0.,dot(nWorld,normalize(p.xyz)));
            vec3 rockCol=mix(rockTint*.75,grassTint*1.25,smoothstep(.52,.80,top));
            vec3 iceCol=mix(vec3(.24,.62,.82),vec3(.90,.96,1.),smoothstep(.45,.82,top));
            vec3 islandAlbedo=mix(rockCol,iceCol,islandBiome);
            tint=islandAlbedo*(mix(skyZenith,skyHorizon,.55)*.62+sunColor*(.28+.88*ndl));
          #endif
        #else
          p=modelMatrix*p;
          nWorld=normalize(mat3(modelMatrix)*normal);
          float ndl=max(0.,dot(nWorld,sunDir));
          vec3 hullAlbedo=vec3(.55,.58,.62);
          float emissiveBoost=0.;
          #if defined(USE_COLOR) || defined(USE_COLOR_ALPHA)
            hullAlbedo=color.rgb;
            if(hullAlbedo.r>.82 && hullAlbedo.b<.25) emissiveBoost=1.2;
          #endif
          tint=hullAlbedo*(mix(skyZenith,skyHorizon,.5)*.58+sunColor*(.32+.95*ndl)+vec3(emissiveBoost));
        #endif
        float r=length(p.xyz);
        front=smoothstep(.12,.52,p.z/r)*smoothstep(41.75,42.35,r);
        p.xyz*=pow(42./max(42.,r),1.88);
        gl_Position=projectionMatrix*viewMatrix*p;
      }`,
    fragmentShader: /*glsl*/`
      varying vec3 tint;
      varying float front;
      void main(){
        if(front<.02)discard;
        gl_FragColor=vec4(tint,front);
      }`,
    side: T.DoubleSide,
  })
  material.vertexColors = true

  function register(root) {
    if (!root) return
    if (Array.isArray(root)) {
      for (const item of root) register(item)
      return
    }
    if (root.isMesh) root.layers.enable(1)
    else if (root.traverse) root.traverse(obj => { if (obj.isMesh) obj.layers.enable(1) })
  }
  register(reflectors)

  return {
    texture: image.texture,
    register,
    setSize(nextSize) {
      if (nextSize !== image.width) image.setSize(nextSize, nextSize)
    },
    render(renderer, scene, camera) {
      camera.layers.set(1)
      scene.overrideMaterial = material
      renderer.setRenderTarget(image)
      renderer.setClearColor(0x000000, 0)
      renderer.clear()
      renderer.render(scene, camera)
      scene.overrideMaterial = null
      camera.layers.set(0)
    },
  }
}
