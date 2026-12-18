import * as T from 'three'
import {OrbitControls} from 'three/addons/controls/OrbitControls.js'
import {TransformControls} from 'three/addons/controls/TransformControls.js'
import {RoundedBoxGeometry} from 'three/addons/geometries/RoundedBoxGeometry.js'
import {dental} from './enamel.js'
import {archMaterial,archOutline,displacementColor,updateCollar} from './previewMaterials'
import {finish} from './finish.js'
import {Tissue} from './tissue'
import type {Case,Display,Landmark,Pose,View} from './case'
import type {Part,Plan} from './types'
import {location} from './case'

type Camera=T.OrthographicCamera | T.PerspectiveCamera
const identity=new T.Matrix4()
const V=T.Vector3
type Model={
 part:Part, mesh:T.Mesh, ghost?:T.Mesh, fast?:T.ShaderMaterial, tissue?:Tissue, cad:T.MeshStandardMaterial,
 original:T.Material|T.Material[], photo:T.Material|T.Material[], heat?:ReturnType<typeof heatSurface>, attachment?:T.Mesh
}
export interface RenderState extends Display{
 transforms:Pose
 comparison?:Pose
 isolated?:string
 plan:Plan
}

// A single scalar per vertex for worker results. Displacement uses the same
// rigid transform as the tooth, without CPU color generation or buffer uploads.
function heatSurface(part:Part){
 const geometry=new T.BufferGeometry()
 geometry.setAttribute('position',part.geometry.getAttribute('position'))
 geometry.setIndex(part.geometry.index)
 geometry.setAttribute('gap',new T.BufferAttribute(new Float32Array(geometry.attributes.position.count),1))
 const material=new T.ShaderMaterial({
  side:T.DoubleSide,transparent:true,polygonOffset:true,polygonOffsetFactor:-1,polygonOffsetUnits:-2,depthWrite:false,
  uniforms:{
   occlusion:{value:false},
   colors:{value:[0xff443a,0xffaf32,0xffea66,0x43d5ba].map(hex=>new T.Color(hex))}
  },
  vertexShader:`
   uniform bool occlusion;
   uniform vec3 colors[4];
   attribute float gap;
   ${displacementColor}
   varying vec4 tint;
   void main(){
    if(occlusion){
     vec3 c=gap<0.?colors[0]:gap<.05?colors[1]:gap<.25?colors[2]:colors[3];
     tint=vec4(c,gap>=.5?0.:.85);
    }else{
     float d=distance(position,(modelMatrix*vec4(position,1.)).xyz);
     tint=vec4(displacementColor(d),.85);
    }
    gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
   }`,
  fragmentShader:`
   varying vec4 tint;
   void main(){
    gl_FragColor=tint;
    #include <colorspace_fragment>
   }`
 })
 const mesh=new T.Mesh(geometry,material)
 mesh.matrixAutoUpdate=false
 return mesh
}

export class DentalScene{
 private scene=new T.Scene()
 private renderer:T.WebGLRenderer
 private pass?:ReturnType<typeof finish>
 private textures?:ReturnType<typeof dental>
 private models:Model[]=[]
 private outlines:Partial<Record<Part["arch"],ReturnType<typeof archOutline>>>={}
 private bounds=new T.Box3()
 private center=new V()
 private span=70
 private camera:Camera=new T.OrthographicCamera()
 private controls:OrbitControls
 private gizmo?:TransformControls
 private pivot=new T.Object3D()
 private drag?:{model:Model,inverse:T.Matrix4,initial:T.Matrix4}
 private request=0
 private transition?:{start:number,from:T.Quaternion,to:T.Quaternion,target:T.Vector3,distance:number}
 private drawn=false
 private disposed=false
 private observer:ResizeObserver
 private view:View='Front'
 private state!:RenderState
 private down?:T.Vector2
 private tileMaps:T.Texture[]=[]
 private keyLight=new T.DirectionalLight(0xfff6eb,1.82)
 onEmpty=()=>{}
 onPick=(mark:Landmark,group:boolean)=>{}
 onEdit=(id:string,transform:T.Matrix4)=>{}
 onDraw=()=>{}
 onCamera=(source:DentalScene)=>{}
 cameraRevision=0
 private syncing=false
 constructor(private canvas:HTMLCanvasElement, private data:Case, private preview=false){
  this.renderer=new T.WebGLRenderer({canvas,alpha:true,antialias:true})
  this.renderer.setClearColor(0x000000,0)
  this.renderer.shadowMap.type=T.PCFSoftShadowMap
  this.controls=new OrbitControls(this.camera,canvas)
  this.controls.enableRotate=this.controls.enablePan=!preview
  this.controls.addEventListener('start',()=>this.finishTransition())
  this.controls.addEventListener('change',()=>{
   this.cameraRevision++
   this.schedule()
   if(!this.syncing)this.onCamera(this)
  })
  if(!preview)this.gizmo=this.createGizmo()
  if(data.illustrative)this.textures=dental(()=>this.schedule())
  for(const part of data.parts){
   const {geometry,kind,arch}=part
   if(!geometry.boundingBox)geometry.computeBoundingBox()
   this.bounds.union(geometry.boundingBox!)
   const gum=kind==='gingiva'
   const cad=new T.MeshStandardMaterial({color:gum?0xda8884:kind==='scan'?0xd0d7db:0xfff7e9,roughness:gum?.56:.42,side:T.DoubleSide})
   const original=part.material??new T.MeshStandardMaterial({color:geometry.hasAttribute('color')?0xffffff:0xd5d9dd,vertexColors:geometry.hasAttribute('color'),side:T.DoubleSide})
   const fast=this.textures?archMaterial(kind,arch==='lower',this.textures):undefined
   const photo=!part.material&&!geometry.hasAttribute('color')?cad:original
   const mesh=new T.Mesh(geometry,fast??photo)
   mesh.castShadow=mesh.receiveShadow=true
   mesh.matrixAutoUpdate=false
   mesh.userData.part=part
   const ghost=fast||kind!=='tooth'?undefined:new T.Mesh(geometry,new T.MeshBasicMaterial({color:0x56e9fc,transparent:true,opacity:.29,depthWrite:false,side:T.FrontSide,polygonOffset:true,polygonOffsetFactor:-1}))
   if(ghost){ghost.matrixAutoUpdate=false;this.scene.add(ghost)}
   this.models.push({part,mesh,ghost,cad,original,photo,fast})
   this.scene.add(mesh)
  }
  if(data.illustrative)for(const arch of ['upper','lower'] as const){
   const teeth=data.parts.filter(p=>p.kind==='tooth'&&p.arch===arch)
   if(!teeth.length)continue
   const outline=this.outlines[arch]=archOutline(teeth)
   this.scene.add(outline.mesh)
  }
  this.bounds.getCenter(this.center)
  this.span=Math.max(1,this.bounds.getSize(new V()).length())
  this.scene.add(new T.HemisphereLight(0xf5f9ff,0xffe7dd,1.23))
  const key=this.keyLight
  key.castShadow=true
  key.target.position.copy(this.center)
  key.shadow.mapSize.set(1024,1024)
  key.shadow.bias=-.0003;key.shadow.normalBias=.055
  const r=this.span*.55
  Object.assign(key.shadow.camera,{left:-r,right:r,top:r,bottom:-r,near:r*.1,far:r*5})
  key.shadow.camera.updateProjectionMatrix()
  this.scene.add(key,key.target)
  for(const [x,y,z,power] of [[.7,-.4,.6,1.06],[.3,.5,-.6,1.45],[-.3,-.7,-.4,1.05]]){
   const light=new T.DirectionalLight(0xf6f9ff,power)
   light.position.set(x,y,z); this.scene.add(light)
  }
  this.observer=new ResizeObserver(()=>this.resize())
  this.observer.observe(canvas)
  canvas.addEventListener('pointerdown',this.pointerStart)
  canvas.addEventListener('pointerup',this.pointerEnd)
  this.resize()
 }
 // Keep the full editing tools available with the fast photo shader. Only
 // explicit detailed material choices need the composite pass and CPU tissue solver.
 private prepareDetailed(){
  if(this.pass)return
  this.pass=finish()
  for(const model of this.models){
   const {part}=model
   const gum=part.kind==='gingiva'
   if(gum)model.tissue=new Tissue(part,this.data.parts.filter(p=>p.arch===part.arch&&p.kind==='tooth'))
   if(this.textures&&part.kind!=='base'){
    const tile=this.textures.neutral.clone()
    this.tileMaps.push(tile)
    model.photo=this.textures.surface(gum,tile)
   }
  }
 }
 private createGizmo(){
  const gizmo=new TransformControls(this.camera,this.canvas)
  gizmo.size=.6
  gizmo.addEventListener('dragging-changed',e=>{
   this.controls.enabled=!e.value
   this.down=undefined
   if(e.value){
    const model=this.models.find(m=>m.part.id===this.state.selected[0])!
    this.pivot.updateMatrix()
    this.drag={model,inverse:this.pivot.matrix.clone().invert(),initial:model.mesh.matrix.clone()}
   }else if(this.drag){
    const {model}=this.drag
    this.drag=undefined
    this.onEdit(model.part.id,model.mesh.matrix.clone())
   }
  })
  gizmo.addEventListener('objectChange',()=>{
   if(!this.drag)return
   this.pivot.updateMatrix()
   const {model,inverse,initial}=this.drag
   model.mesh.matrix.copy(this.pivot.matrix).multiply(inverse).multiply(initial)
   model.mesh.matrixWorldNeedsUpdate=true
   this.schedule()
  })
  gizmo.addEventListener('change',()=>this.schedule())
  this.scene.add(this.pivot,gizmo.getHelper())
  return gizmo
 }
 private pointerStart=(event:PointerEvent)=>{
  this.down=!this.drag&&event.button===0&&event.isPrimary?new T.Vector2(event.clientX,event.clientY):undefined
 }
 private pointerEnd=(event:PointerEvent)=>{
  if(!this.down||this.down.distanceTo(new T.Vector2(event.clientX,event.clientY))>4)return
  this.down=undefined
  const rect=this.canvas.getBoundingClientRect()
  const ray=new T.Raycaster()
  ray.setFromCamera(new T.Vector2((event.clientX-rect.left)/rect.width*2-1,1-(event.clientY-rect.top)/rect.height*2),this.camera)
  const hit=ray.intersectObjects(this.models.filter(m=>m.mesh.visible).map(m=>m.mesh),false)[0]
  if(!hit?.face){this.onEmpty();return}
  const part:Part=hit.object.userData.part
  if(part.kind!=='tooth'&&this.state.tool!=='Measure')return
  const point=hit.object.worldToLocal(hit.point.clone())
  const normal=hit.face.normal.clone()
  if(normal.clone().transformDirection(hit.object.matrixWorld).dot(ray.ray.direction)>0)normal.negate()
  this.onPick({id:part.id,point:point.toArray(),normal:normal.toArray()},event.shiftKey)
 }
 private resize(){
  const {clientWidth:w,clientHeight:h}=this.canvas
  if(!w||!h)return
  const ratio=Math.min(window.devicePixelRatio,this.data.illustrative ? 1.5 : 2)
  if(this.renderer.getPixelRatio()===ratio&&this.canvas.width===Math.floor(w*ratio)&&this.canvas.height===Math.floor(h*ratio))return
  this.renderer.setPixelRatio(ratio)
  this.renderer.setSize(w,h,false)
  this.preset(this.view)
 }
 // Interpolate the viewing direction around the arch. Linear position
 // interpolation would cut through the model on opposite camera presets.
 private stepTransition(now:number){
  const move=this.transition
  if(!move)return
  const t=T.MathUtils.clamp((now-move.start)/280,0,1)
  this.camera.quaternion.slerpQuaternions(move.from,move.to,t*t*(3-2*t))
  this.camera.position.set(0,0,move.distance).applyQuaternion(this.camera.quaternion).add(move.target)
  this.camera.updateMatrixWorld()
  this.cameraRevision++
  if(t===1)this.transition=undefined
  else this.schedule()
 }
 private finishTransition(){
  if(!this.transition)return
  this.stepTransition(Infinity)
  this.schedule()
 }
 preset(view:View,animate=false){
  const from=this.camera.quaternion.clone()
  const moving=animate&&this.drawn&&view!==this.view&&!window.matchMedia('(prefers-reduced-motion: reduce)').matches
  this.transition=undefined
  this.cameraRevision++
  this.view=view
  const {clientWidth:w,clientHeight:h}=this.canvas
  if(!w||!h)return
  const [x,y,z]=({'Front':[0,0,1],'Right':[-1,0,.14],'Left':[1,0,.14],'Posterior':[0,0,-1],'Upper occlusal':[0,-1,0],'Lower occlusal':[0,1,0]})[view]
  const box=new T.Box3()
  for(const {part} of this.models){
   if(this.state?.isolated && this.state.isolated!==part.id)continue
   if(!this.state||this.state.visibility[part.arch])box.union(part.geometry.boundingBox!)
  }
  if(box.isEmpty())box.copy(this.bounds)
  const size=box.getSize(new V()),target=box.getCenter(new V())
  const fill=this.state?.isolated ? .56 : this.preview ? .78 : Math.min(.69,Math.max(.46,(h-132)/h*.91))
  const height=Math.max((y?size.z:size.y+ (this.state?.gap||0))/fill,(x?size.z+.14*size.x:size.x)*h/w/(this.preview ? .91 : .80),1)
  const dist=this.span*2.25,near=this.span*.01,far=this.span*8
  const cam=this.state?.projection?new T.PerspectiveCamera(T.MathUtils.radToDeg(2*Math.atan(height/2/dist)),w/h,near,far):new T.OrthographicCamera(-height*w/h/2,height*w/h/2,height/2,-height/2,near,far)
  cam.position.set(x,y,z).normalize().multiplyScalar(dist).add(target)
  cam.up.set(0,y?0:1,-y)
  cam.lookAt(target)
  this.camera=cam
  this.controls.object=cam
  this.controls.target.copy(target)
  this.controls.minDistance=this.span*.35;this.controls.maxDistance=this.span*6
  this.controls.minZoom=.4;this.controls.maxZoom=10
  if(this.gizmo)this.gizmo.camera=cam
  this.controls.update()
  if(moving)this.transition={start:performance.now(),from,to:cam.quaternion.clone(),target,distance:dist}
  this.schedule()
 }
 sync(source:DentalScene){
  if(this.syncing||source.camera.type!==this.camera.type)return
  this.cameraRevision++
  this.transition=undefined
  this.syncing=true
  this.camera.copy(source.camera)
  this.controls.target.copy(source.controls.target);this.controls.update()
  this.syncing=false
  this.schedule()
 }
 zoom(k:number){
  this.finishTransition()
  this.cameraRevision++
  const cam=this.camera
  if(cam instanceof T.PerspectiveCamera)cam.position.lerp(this.controls.target,1-1/k)
  else cam.zoom=T.MathUtils.clamp(cam.zoom*k,.4,10)
  cam.updateProjectionMatrix();this.controls.update();this.schedule()
 }
 update(state:RenderState){
  const prev=this.state
  this.state=state
  if(state.projection!==prev?.projection||state.isolated!==prev?.isolated)this.preset(this.view)
  const showOriginal=state.mode==='Original scan'
  const fast=state.mode==='Fast preview'
  if(!fast)this.prepareDetailed()
  this.renderer.shadowMap.enabled=!fast
  for(const arch of ['upper','lower'] as const){
   const shift=(arch==='upper'?1:-1)*state.gap*.5
   this.outlines[arch]?.update(state.transforms,state.visibility[arch]?state.comparison:undefined,shift)
  }
  for(const m of this.models){
   const {part,mesh,cad,photo,original,ghost,tissue}=m
   const {id,arch,kind}=part
   const visible=(!state.isolated||id===state.isolated)&&state.visibility[arch]&&(state.gums||kind==='tooth'||kind==='scan')
   const shift=(arch==='upper'?1:-1)*state.gap*.5
   mesh.visible=visible
   mesh.matrix.copy(state.transforms[id]??identity)
   mesh.matrix.elements[13]+=shift
   mesh.matrixWorldNeedsUpdate=true
   const active=state.selected.includes(id)&&!showOriginal
   if(fast&&m.fast){
    mesh.geometry=part.geometry
    mesh.material=m.fast
    const uniforms=m.fast.uniforms
    uniforms.selected.value=Number(active)
    uniforms.collarShadow.value=Number(state.gums&&!state.isolated)
    uniforms.biteShadow.value=state.visibility.upper&&!state.isolated?Math.max(0,1-state.gap/3):0
    uniforms.displacement.value=state.overlay==='Displacement'
    if(kind==='gingiva'&&visible)updateCollar(m.fast,part.geometry.userData.crowns,state.transforms)
   }else{
    if(tissue){
     mesh.geometry=tissue.geometry
     if(prev?.transforms!==state.transforms||prev.mode!==state.mode)tissue.update(state.transforms)
    }
    mesh.material=kind==='base'||showOriginal&&!this.data.illustrative?original:state.mode==='Clinical CAD'?cad:photo
    for(const mat of Array.isArray(mesh.material)?mesh.material:[mesh.material]){
     if(mat instanceof T.MeshStandardMaterial)mat.emissive.setHex(active?0x0b383e:0)
    }
   }
   if(ghost){
    const reference=state.comparison?.[id]
    ghost.visible=!!reference&&visible&&!reference.equals(state.transforms[id])
    if(ghost.visible&&reference){
     ghost.matrix.copy(reference)
     ghost.matrix.elements[13]+=shift;ghost.matrixWorldNeedsUpdate=true
    }
   }
   const item=state.plan.attachments[id]
   if(visible&&state.attachments&&item&&!showOriginal){
    if(!m.attachment){
     m.attachment=new T.Mesh(new RoundedBoxGeometry(2.7,1.7,.95,2,.26),new T.MeshStandardMaterial({color:0x79ddda,roughness:.42}))
     this.scene.add(m.attachment)
    }
    m.attachment.visible=true
    m.attachment.position.fromArray(item.point).applyMatrix4(mesh.matrix)
    m.attachment.quaternion.setFromUnitVectors(new V(0,0,1),new V(...item.normal).normalize().transformDirection(mesh.matrix))
   }else if(m.attachment)m.attachment.visible=false
   const dist=state.overlay==='Occlusion'?state.result?.distances?.[id]:undefined
   if(visible&&(dist||!fast&&state.overlay==='Displacement'&&kind==='tooth')){
    if(!m.heat){
     m.heat=heatSurface(part)
     this.scene.add(m.heat)
    }
    const heat=m.heat
    heat.matrix.copy(mesh.matrix);heat.matrixWorldNeedsUpdate=true
    heat.material.uniforms.occlusion.value=!!dist
    if(dist&&(!heat.visible||prev?.result!==state.result||prev.overlay!==state.overlay)){
     const gap=heat.geometry.getAttribute('gap')
     gap.array.set(dist)
     gap.needsUpdate=true
    }
    heat.visible=true
   }else if(m.heat)m.heat.visible=false
  }
  if(!this.gizmo){this.schedule();return}
  if(this.drag)return
  const id=state.selected[0]
  if(id&&state.selected.length===1&&!state.plan.moves[id].locked&&(state.tool==='Translate'||state.tool==='Rotate')&&this.models.some(m=>m.part.id===id&&m.mesh.visible)){
   this.pivot.position.copy(this.data.axes[id].center).add(new V(...state.plan.moves[id].pivot)).applyMatrix4(state.transforms[id])
   this.pivot.quaternion.identity()
   this.gizmo.setMode(state.tool==='Translate'?'translate':'rotate')
   this.gizmo.attach(this.pivot)
  }else this.gizmo.detach()
  this.schedule()
 }
 project(point:T.Vector3){
  const v=point.clone().project(this.camera)
  return [(1+v.x)*this.canvas.clientWidth/2,(1-v.y)*this.canvas.clientHeight/2]
 }
 orientation(){
  return this.camera.quaternion.clone().invert()
 }
 worldPerPixel(){
  const c=this.camera
  return (c instanceof T.OrthographicCamera?(c.top-c.bottom)/c.zoom:2*c.position.distanceTo(this.controls.target)*Math.tan(T.MathUtils.degToRad(c.fov/2)))/this.canvas.clientHeight
 }
 world(mark:Landmark){
  const point=location(mark,this.state.transforms)
  point.y+=(this.models.find(m=>m.part.id===mark.id)?.part.arch==='upper'?1:-1)*this.state.gap/2
  return point
 }
 private schedule(){
  if(this.request||this.disposed)return
  this.request=requestAnimationFrame(()=>{this.request=0;this.draw()})
 }
 draw(){
  if(!this.state||this.disposed)return
  // Compile the outline program on the initial draw. At stage zero every
  // crown in the batch is masked, so no outline pixels are visible yet.
  if(!this.drawn&&this.state.comparison)for(const outline of Object.values(this.outlines))outline.mesh.visible=true
  this.drawn=true
  this.stepTransition(performance.now())
  const cam=this.camera,r=this.renderer
  this.keyLight.position.set(-.43,.62,1).normalize().applyQuaternion(cam.quaternion).multiplyScalar(this.span).add(this.center)
  if(!this.pass||this.state.mode==='Fast preview'){
   r.render(this.scene,cam)
   this.onDraw()
   return
  }
  const {depthTarget,post,composite,ortho}=this.pass
  const size=post.uniforms.size.value
  r.getDrawingBufferSize(size)
  if(!size.x||!size.y)return
  const scale=Math.min(1,1920/Math.max(size.x,size.y))
  size.set(Math.round(size.x*scale),Math.round(size.y*scale))
  depthTarget.setSize(size.x,size.y)
  post.uniforms.units.value=this.worldPerPixel()*this.canvas.clientHeight/size.y
  post.uniforms.clip.value.set(cam.near,cam.far,+(cam instanceof T.OrthographicCamera))
  r.setRenderTarget(depthTarget);r.render(this.scene,cam)
  r.setRenderTarget(null);r.render(composite,ortho)
  this.onDraw()
 }
 async loadMaps(file:File){
  if(file.size>8000000)throw Error('File too large')
  const match=(await file.text()).match(/const maps=(\[.*?\]), loader=/)
  const maps=match?JSON.parse(match[1]):[]
  if(!Array.isArray(maps)||maps.length!==28||!maps.every(x=>typeof x==='string'&&x.length<10000&&/^\/9j\/[A-Za-z0-9+/=]+$/.test(x)))throw Error('Expected 28 JPEG maps in ArchViewer-Anatomy.html')
  const images=await Promise.all(maps.map(x=>new T.ImageLoader().loadAsync('data:image/jpeg;base64,'+x)))
  this.prepareDetailed()
  this.models.filter(m=>m.part.kind==='tooth').forEach((m,i)=>{
   const tile=this.tileMaps[this.models.filter(n=>n.part.kind!=='base').indexOf(m)]
   tile.source=new T.Source(images[i]);tile.needsUpdate=true
  })
  this.schedule()
 }
 dispose(){
  this.disposed=true
  this.observer.disconnect();cancelAnimationFrame(this.request)
  this.canvas.removeEventListener('pointerdown',this.pointerStart)
  this.canvas.removeEventListener('pointerup',this.pointerEnd)
  this.controls.dispose();this.gizmo?.dispose()
  for(const outline of Object.values(this.outlines)){
   outline.mesh.geometry.dispose();outline.mesh.material.dispose()
  }
  for(const m of this.models){
   m.fast?.dispose()
   m.tissue?.dispose()
   for(const obj of [m.heat,m.ghost,m.attachment]){
    if(!obj)continue
    if(obj!==m.ghost)obj.geometry.dispose()
    for(const mat of [obj.material].flat())mat.dispose()
   }
   for(const mat of new Set([m.photo,m.cad,m.original].flat()))if(![m.part.material].flat().includes(mat))mat.dispose()
  }
  if(this.textures)for(const map of [...this.tileMaps,...this.textures.atlas,this.textures.neutral])map.dispose()
  this.keyLight.shadow.dispose()
  if(this.pass){
   this.pass.depthTarget.dispose();this.pass.post.dispose()
   ;(this.pass.composite.children[0] as T.Mesh).geometry.dispose()
  }
  this.renderer.dispose()
 }
}
