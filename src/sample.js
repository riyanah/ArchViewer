import * as T from 'three'
import upperAsset from '../maxilla.js'
import lowerAsset from '../mandible.js'
// Preserve the two fitted endpoints of the original illustrative case.
const fittedLower=[[[0.0291,0.2072],[0.0323,0.0391],[0.0463,-0.0598],[-0.0948,-0.1415],[-0.0954,-0.1247],[0.1433,0.0576],[0.1222,0.1651],[0.0219,-0.4707],[-0.6786,0.4113],[0.716,-0.5391],[-0.2953,0.5404],[0.0639,-0.1466],[0.0063,-0.0603],[-0.0171,0.122]],[[0.0184,0.1752],[-0.0059,-0.1041],[-0.1622,-0.3106],[-0.1399,-0.4109],[-0.7316,-0.0915],[-0.0532,0.3928],[-0.0755,0.5935],[-0.0173,0.1804],[0.0918,0.3565],[0.7759,-0.1087],[0.1388,-0.4344],[0.175,-0.3196],[0.012,-0.1065],[-0.0264,0.1879]]]
const fittedUpper=[[[0.2425,1.1407],[0.6049,1.4673],[0.1948,1.0568],[0.5394,-0.4043],[0.6752,-0.6563],[0.3307,-1.4098],[0.195,-1.1944],[-0.1332,-1.1123],[-0.4232,-1.5347],[-0.6736,-1.1955],[-0.5609,-0.0049],[-0.0464,0.5511],[-0.6297,1.5068],[-0.3155,1.7895]],[[0.3695,2.0955],[0.8776,1.7427],[-0.2079,1.0507],[1.016,-0.0884],[0.5992,-1.6337],[0.7135,-1.8061],[0.0874,-1.3441],[-0.0998,-1.3912],[-0.7026,-1.8075],[-0.596,-1.6218],[-1.0152,-0.0965],[0.211,1.0454],[-0.8819,1.7527],[-0.3707,2.1023]]]

const soft=(t)=>Math.min(1,Math.max(0,t)),sCurve=t=>soft(t)**2*(3-2*soft(t)),bell=x=>Math.exp(-x*x)
// Human Teeth by b2przemo, CC BY 3.0. Subdivision and displacement baked in Blender.
// Each part contains quantized model-space coordinates, original UVs and triangle indices.
function unpackPart(u,id){
 const [count,data]=(u?upperAsset:lowerAsset)[id]
 const decoded=atob(data),raw=new Uint8Array(decoded.length)
 for(let i=0;i<decoded.length;i++)raw[i]=decoded.charCodeAt(i)
 const words=new Int16Array(raw.buffer)
 const xyz=new Float32Array(3*count),uv=new Float32Array(2*count),detail=new Float32Array(2*count)
 const geom=new T.BufferGeometry()
 for(let i=0;i<count;i++){
   for(let j=0;j<3;j++)xyz[i*3+j]=words[5*i+j]/860
   for(let j=0;j<2;j++)uv[i*2+j]=(words[5*i+3+j]&65535)/65535
   detail[2*i]=.5+xyz[3*i]/12
   detail[2*i+1]=soft((xyz[3*i+1]-2)/13)
 }
 geom.setAttribute('position',new T.BufferAttribute(xyz,3))
 geom.setAttribute('uv',new T.BufferAttribute(uv,2))
 geom.setAttribute('personal',new T.BufferAttribute(detail,2))
 geom.setIndex(new T.BufferAttribute(new Uint16Array(raw.buffer,10*count),1))
 geom.computeVertexNormals()
 return geom
}

// Approximate palatal vault. Folds are illustrative, with a central seam and shallow anterior rugae.
function addVault(group,mat){
 const v=[],uv=[],rgb=[],idx=[],nx=138,nz=148
 for(let i=0;i<=nz;i++)for(let j=0;j<=nx;j++){
  const t=i/nz,s=2*j/nx-1,z=-21.1+42.3*t+1.3*bell(s/.56)*(1-t)**4,
   width=22.9*Math.sqrt(1-(Math.max(0,z)/21.65)**2),x=s*width,r=Math.abs(x),
   dome=Math.max(0,1-s*s)**1.28*sCurve((20.6-z)/17),
   seam=bell(x/.65)*sCurve((17-z)/7)
  let fold=0
  for(let k=0;k<5;k++){
   const line=14.22-2.28*k-.215*r+.53*Math.sin(.66*r+k*1.63+x*.12)+.13*Math.sin(x*1.44)
   fold+=bell((z-line)/(.58+.05*k))*sCurve((r-.84)/2)*sCurve((10.3+k*1.35-r)/4)*(1-.135*k)
  }
  const y=7.8+7.42*dome-2.18*sCurve((z-1)/12)-.21*seam-.68*fold-.74*bell(x/1.56)*bell((z-15.82)/1.75)
  const tone=.9+.087*fold+.043*seam-.095*dome
  v.push(x,y,z);rgb.push(.84*tone,.219*tone,.194*tone);uv.push(x/23,z/22)
  const a=i*(nx+1)+j,b=a+nx+1
  if(i<nz&&j<nx)idx.push(a,a+1,b,b,a+1,b+1)
 }
 // The top is planar. Only the curved outline and a center vertex are
 // needed to close it, instead of duplicating the entire folded surface.
 const base=v.length/3
 v.push(0,16.91,0);rgb.push(.57,.155,.15);uv.push(0,0)
 const border=[]
 for(let j=0;j<=nx;j++)border.push(j)
 for(let i=1;i<=nz;i++)border.push(i*(nx+1)+nx)
 for(let j=nx-1;j>=0;j--)border.push(nz*(nx+1)+j)
 for(let i=nz-1;i>0;i--)border.push(i*(nx+1))
 border.forEach((i,j)=>{
  v.push(v[i*3],16.91,v[i*3+2]);rgb.push(.57,.155,.15);uv.push(uv[2*i],uv[2*i+1])
  idx.push(base,base+1+(j+1)%border.length,base+1+j)
 })
 for(let j=0;j<nx;j++)idx.push(j,j+base+1,j+1,j+1,j+base+1,j+base+2)
 const geom=new T.BufferGeometry()
 for(let [key,array,n] of [['uv',uv,2],['position',v,3],['color',rgb,3]])geom.setAttribute(key,new T.Float32BufferAttribute(array,n))
 geom.setIndex(idx);geom.computeVertexNormals()
 group.add(new T.Mesh(geom,mat))
}

function fittedTissue(group,u,row,preview){
 const geom=unpackPart(u,14),mesh=new T.Mesh(geom)
 mesh.name='gingiva'; group.add(mesh)
 if(preview)geom.userData.crowns=row.map(m=>m.userData.code)
 const p=geom.attributes.position,base=p.array.slice()
 const weights=new Float32Array(p.count*14)
 for(let i=0;i<p.count;i++){
  const x=p.getX(i),y=Math.abs(p.getY(i)),z=p.getZ(i)
  let total=0
  for(let j=0;j<14;j++){
    const b=row[j].userData.base,w=Math.exp(-((b.x-x)**2+(b.z-z)**2)/(34+2*y))
    weights[14*i+j]=w;total+=w
  }
  for(let j=0;j<14;j++)weights[14*i+j]*=(1-.74*sCurve((y-8)/10))/total
 }
 if(preview){
  const neighbors=new Float32Array(3*p.count),influence=new Float32Array(3*p.count)
  for(let i=0;i<p.count;i++){
   const offset=i*3
   let sum=0
   for(let j=0;j<14;j++){
    const w=weights[i*14+j]
    sum+=w
    for(let k=offset;k<offset+3;k++){
     if(w<=influence[k])continue
     for(let n=offset+2;n>k;n--){
      influence[n]=influence[n-1];neighbors[n]=neighbors[n-1]
     }
     influence[k]=w;neighbors[k]=j;break
    }
   }
   const scale=sum/(influence[offset]+influence[offset+1]+influence[offset+2])
   for(let k=offset;k<offset+3;k++)influence[k]*=scale
  }
  geom.setAttribute('neighbors',new T.BufferAttribute(neighbors,3))
  geom.setAttribute('weights',new T.BufferAttribute(influence,3))
 }
 if(u)addVault(group,new T.MeshPhysicalMaterial({vertexColors:true,side:T.DoubleSide,roughness:.52}))
 const border=(u?upperAsset:lowerAsset)[14][2]
 const outline=border.map(i=>new T.Vector2(p.getX(i),p.getZ(i)))
 const lid=new T.BufferGeometry(),flat=new T.BufferAttribute(new Float32Array(border.length*3),3)
 lid.setAttribute('position',flat)
 lid.setIndex(T.ShapeUtils.triangulateShape(outline,[]).flat())
 const trim=new T.Mesh(lid,new T.MeshStandardMaterial({color:0xc46e71,roughness:.63,side:T.DoubleSide}))
 trim.frustumCulled=false;group.add(trim)
   const shift=row.map(m=>new T.Vector3(0,4.5,0).applyQuaternion(m.quaternion).add(m.position).sub(m.userData.base))
   for(let i=0;i<p.count;i++){
    let x=base[3*i],z=base[3*i+2]
    for(let j=0;j<14;j++){
     x+=weights[i*14+j]*shift[j].x;z+=weights[i*14+j]*shift[j].z
    }
    p.setXYZ(i,x,base[3*i+1],z)
   }
   p.needsUpdate=true;geom.computeVertexNormals()
   border.forEach((i,j)=>flat.setXYZ(j,p.getX(i),p.getY(i),p.getZ(i)))
   lid.computeVertexNormals()

}
// Bake a soft shadow at the fitted gum line once. Only the small reference
// model uses this grid. The collar follows each crown during playback.
function collarShade(gum,row){
 const surface=gum.attributes.position.array
 const bins=new Map()
 const key=(x,y,z)=>Math.floor(x/2)*65536+Math.floor(y/2)*256+Math.floor(z/2)
 for(let i=0;i<surface.length;i+=3){
  const cell=key(surface[i],surface[i+1],surface[i+2])
  if(!bins.has(cell))bins.set(cell,[])
  bins.get(cell).push(i)
 }
 for(const {geometry} of row){
  const points=geometry.attributes.position.array
  const shade=new Float32Array(points.length/3)
  for(let i=0;i<points.length;i+=3){
   const x=points[i],y=points[i+1],z=points[i+2]
   if(Math.abs(y)<2)continue
   // Only the eight closest cells can contribute within one unit.
   const cell=key(x-1,y-1,z-1)
   let nearest=1
   for(let b=0;b<8;b++){
    const bucket=bins.get(cell+(b>>2)*65536+((b>>1)&1)*256+(b&1))
    if(!bucket)continue
    for(const j of bucket){
     const d=(x-surface[j])**2+(y-surface[j+1])**2+(z-surface[j+2])**2
     if(d<nearest)nearest=d
    }
   }
   shade[i/3]=1-sCurve(nearest)
  }
  geometry.setAttribute('collar',new T.BufferAttribute(shade,1))
 }
}

export function sample(fit){
 const parts=[], targets={}
 const rows=[[],[]]
 for(let u of [0,1]){
 const arch=u?'upper':'lower'
 const group=new T.Group()
 const bite=new T.Vector3(0,u?-.47:.47,u?1.08:-1.08)
for(let side of [-1,1])for(let k=0;k<7;k++){
let [x,z,a]= (u?[[4.2,21,6],[11.6,19,26],[16.45,14.45,54],[19.7,7,76],[21.5,0,79],[23,-8.6,86],[23.6,-18.6,91]]:[[2.7,19,5],[8.2,17.9,23],[12.7,14.35,51],[16.4,8,68],[18.8,1.4,75],[20.5,-7.3,83],[21,-17.8,90]])[k]
if(u){x+=[0,0,.2,.5,.5,.1,-.6][k]}else{x+=[0,0,0,-.3,-.25,.3,.9][k]} x*=side;a*=side
// Hand-fitted offsets in arbitrary scene units, indexed from central incisor outward.
let delta=(u?(side<0?[[0,.1,-3],[.3,-.35,8],[-.3,-.6,-6],[.35,.4,11],[-.55,-.25,-7],[-.45,0,3],[.25,.4,3]]:[[0,0,2],[-.2,-.15,-5],[.45,.1,3],[-.38,.1,-9],[.35,.45,5],[.1,.2,2],[.4,.3,-4]]):(side<0?[[.5,-1.72,6],[.75,.79,-9],[.65,.18,8],[.25,.1,-5],[.15,0,5],[0,0,0],[0,0,0]]:[[.10,.66,-4],[-.65,-2.04,-10],[-.14,.68,12],[.55,-.3,-7],[.35,.15,6],[0,0,0],[0,0,0]]))[k]

 if(fit)delta=delta.map(value=>value*fit[arch].offsetScale)
 const id=side<0?6-k:7+k
 const code=String((u?(side<0?10:20):(side<0?40:30))+k+1)
 const m=new T.Mesh(unpackPart(u,id))
 m.userData.base=new T.Vector3(x,0,z)
 // Keep the front contact and crown sizes intact. Move the sides of both
 // endpoints together, letting fittedTissue follow from the unchanged base.
 if(fit)x+=side*fit[arch].widthBias*sCurve(k/4)
 rows[u][id]=m
 m.userData.code=code
 m.scale.y=u?-1:1
 function pose(l){
 const [dx,dz]=(u?fittedUpper:fittedLower)[l][id]
 m.position.set(x+delta[0]*(1-l)+dx,(u?1:-1)*13.15,z+delta[1]*(1-l)+dz)
 m.rotation.set((u?-1:1)*(k>=3?(.16*l-.06)*(k===6?.55:1):0),(a+delta[2]*(1-l))*.01745,0,'YXZ')
 m.updateMatrix()
 return m.matrix.clone().setPosition(m.position.clone().add(bite))
 }
 const end=pose(1), start=pose(0)
 targets[code]=end.multiply(start.clone().invert())
 const geometry=m.geometry.applyMatrix4(start)
 if(u){
  const index=geometry.index.array
  for(let i=0;i<index.length;i+=3)[index[i],index[i+1]]=[index[i+1],index[i]]
 }
 parts.push({id:code,kind:'tooth',arch,geometry})
 m.material.dispose()
 }
 fittedTissue(group,u,rows[u],!!fit)
 group.children.forEach((mesh,i)=>{
   const geometry=mesh.geometry.translate(...bite.toArray())
   if(fit&&mesh.name==='gingiva')collarShade(geometry,rows[u])
   parts.push({id:arch+i,kind:mesh.name||'base',arch,geometry,material:mesh.material})
 })
 }
 return {parts,targets}
}