import * as T from 'three'
// Decode once for both panes and subsequent views. Each WebGL renderer owns
// its textures, but the decoded source images can be shared.
let surfaces
export function warmSurfaces(){
 return surfaces??=import('../surfaces.js').then(({default:images})=>{
  const loader=new T.ImageLoader()
  return Promise.all(images.map(src=>loader.loadAsync('data:image/jpeg;base64,'+src)))
 }).catch(()=>{surfaces=undefined;return null})
}
export function dental(refresh){
const detail={value:0}
const atlas=Array.from({length:5},(_,i)=>{
 const t=new T.Texture()
 if(i===0||i===3)t.colorSpace=T.SRGBColorSpace
 t.anisotropy=2
 return t
})
warmSurfaces().then(images=>{
 if(!images)return
 images.forEach((image,i)=>{
  atlas[i].image=image
  atlas[i].needsUpdate=true
 })
 detail.value=1
 refresh()
})
const neutral=new T.DataTexture(new Uint8Array([246,236,220,255]),1,1)
neutral.colorSpace=T.SRGBColorSpace;neutral.needsUpdate=true
const appearance={value:1}
function surface(isGum,sample=neutral){
 const mat=new T.MeshPhysicalMaterial({map:atlas[0],normalMap:atlas[1],side:T.DoubleSide,roughness:isGum?.51:.39,
     clearcoat:isGum?.09:.18,clearcoatRoughness:isGum?.43:.32})
 mat.normalScale.setScalar(isGum?.45:.57)
 mat.customProgramCacheKey=()=>isGum?'gingiva':'enamel'
 mat.onBeforeCompile=shader=>{
  Object.assign(shader.uniforms,{cavity:{value:atlas[2]},scatterTint:{value:atlas[3]},scatterMask:{value:atlas[4]},photoTile:{value:sample},appearance})
  shader.vertexShader='attribute vec2 personal; varying vec2 tileUV;\n'+shader.vertexShader.replace('#include <uv_vertex>','#include <uv_vertex>\n tileUV=personal;')
  shader.fragmentShader='varying vec2 tileUV;uniform sampler2D cavity,scatterTint,scatterMask,photoTile;uniform float appearance;\n'+shader.fragmentShader
  shader.fragmentShader=shader.fragmentShader.replace('#include <map_fragment>',`
    vec3 texel=texture2D(map,vMapUv).rgb;
    float detail=texture2D(cavity,vMapUv).r-.5;
    float weight=texture2D(scatterMask,vMapUv).r;
    vec3 tint=texture2D(scatterTint,vMapUv).rgb;
    ${isGum?`
     vec3 tissue=mix(vec3(.68,.206,.204),texel*vec3(.94,.94,1.18),.48);
     tissue+=.055*tint*weight;
     diffuseColor.rgb*=mix(vec3(.68,.238,.226),tissue,appearance)*clamp(1.+detail*.79,.71,1.22);
    `:`
     vec3 sampleColor=texture2D(photoTile,tileUV).rgb;
     vec3 ivory=mix(vec3(.917,.874,.815),texel*vec3(1.,1.18,1.42),.55);
     ivory*=mix(vec3(.86,.8,.73),vec3(1.),smoothstep(.23,.68,tileUV.y));
     ivory+=vec3(-.042,.004,.065)*smoothstep(.8,.98,tileUV.y);
     ivory*=mix(vec3(1.),clamp(sampleColor/vec3(.88,.78,.66),vec3(.72),vec3(1.18)),.48);
     ivory*=clamp(1.+detail*1.32,.6,1.16);
     diffuseColor.rgb*=mix(vec3(.89,.854,.79),ivory,appearance);
    `}
  `)
  shader.fragmentShader=shader.fragmentShader.replace('#include <opaque_fragment>',`
   vec3 refl=reflect(-normalize(vViewPosition),normal);
   vec2 panel=(refl.xy-vec2(-.23,.28))*vec2(2.85,11.);
   vec2 panel2=(refl.xy-vec2(.55,-.14))*vec2(10.,2.9);
   float glint=(exp(-dot(panel,panel))+.55*exp(-dot(panel2,panel2)))*smoothstep(.0,.62,refl.z);
   float rim=pow(1.-max(0.,dot(normal,normalize(vViewPosition))),2.);
   outgoingLight+=vec3(1.,.974,.932)*glint*${isGum?'.066':'.15'};
   outgoingLight+=tint*weight*(.035+.13*rim);
   #include <opaque_fragment>
  `)
 }
 return mat
}

return {surface,appearance,atlas,neutral,detail}
}