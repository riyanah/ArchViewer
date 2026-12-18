import {useLayoutEffect,useRef,type MutableRefObject} from 'react'
import {Vector3, type Matrix4} from 'three'
import {DentalScene, type RenderState} from './scene'
import type {Case,Landmark,View} from './case'
import {numberLabel} from './planning'
import type {Contact} from './analysis'

interface Props {
 data:Case
 scene:MutableRefObject<DentalScene|null>
 peer:MutableRefObject<DentalScene|null>
 state:RenderState
 preset:{view:View}
 onPick:(mark:Landmark,group:boolean)=>void
 onEdit:(id:string,m:Matrix4)=>void
 onPair:(key:string)=>void
 universal:boolean
 caption?:string
}
const color={overlap:'#ff7e69',near:'#ffcd72',open:'#acc6dd',plan:'#52e5d0'}
export function status(c:Contact){
 return c.intersects?'overlap':c.distance<.05?'near':'open'
}
export function Viewport(props:Props){
 const {scene,peer,data,state,preset,caption}=props
 const canvas=useRef<HTMLCanvasElement>(null)
 const overlay=useRef<HTMLCanvasElement>(null)
 const pins=useRef<HTMLDivElement>(null)
 useLayoutEffect(()=>{
  const instance=scene.current=new DentalScene(canvas.current!,data)
  instance.onCamera=source=>peer.current?.sync(source)
  return ()=>{instance.dispose();scene.current=null}
 },[data])
 useLayoutEffect(()=>{
  const instance=scene.current!
  instance.onPick=props.onPick
  instance.onEdit=props.onEdit
  instance.onDraw=()=>annotate(instance,overlay.current!,pins.current!,props)
  instance.update(state)
 })
 useLayoutEffect(()=>scene.current?.preset(preset.view),[preset,data])
 return <div className="view">
  <canvas className="model" ref={canvas} aria-label="3D dental model"/>
  <canvas className="overlay" ref={overlay}/>
  <div ref={pins}/>
  {caption&&<span className="caption">{caption}</span>}
 </div>
}

function annotate(scene:DentalScene,canvas:HTMLCanvasElement,pins:HTMLDivElement,props:Props){
 const {state:s,universal,data}=props
 const w=canvas.clientWidth,h=canvas.clientHeight,dpr=devicePixelRatio
 canvas.width=w*dpr;canvas.height=h*dpr
 const c=canvas.getContext('2d')!
 c.scale(dpr,dpr)
 c.font='500 11px system-ui'
 c.textAlign='center'
 c.textBaseline='middle'
 function line(a:number[],b:number[],stroke:string,width=1){
  c.lineWidth=width;c.strokeStyle=stroke;c.beginPath();c.moveTo(a[0],a[1]);c.lineTo(b[0],b[1]);c.stroke()
 }
 function dot(p:number[],fill:string,r=3){
  c.fillStyle=fill;c.beginPath();c.arc(p[0],p[1],r,0,2*Math.PI);c.fill()
 }
 const u=scene.worldPerPixel()
 const size=[.1,.2,.5,1,2,5,10,20,50,100,200].filter(x=>x/u<=105).at(-1)??.1
 const sy=h-74,bx=24+size/u
 const ink='#b8c8d5'
 line([24,sy],[bx,sy],ink)
 for(let i=0;i<=4;i++){
  const x=24+i*size/u/4
  line([x,sy-(i%4?2:5)],[x,sy+2],ink)
 }
 c.fillStyle=ink;c.fillText(`${size} ${data.illustrative?'units':s.projection?'mm at focus':'mm'}`,(24+bx)/2,sy-15)
 const rot=scene.orientation()
 const center=[w-57,h-58]
 const axes=[new Vector3(1,0,0),new Vector3(0,1,0),new Vector3(0,0,1)]
 axes.forEach((v,i)=>{
  v.applyQuaternion(rot)
  const p=[center[0]+v.x*27,center[1]-v.y*27]
  const tint=['#f28b83','#84d2a9','#80baff'][i]
  line(center,p,tint,1.6);dot(p,tint,3)
  c.fillStyle=tint;c.fillText('XYZ'[i],p[0]+v.x*11+(Math.abs(v.z)>.95?-10:0),p[1]-v.y*11-1)
 })
 const contacts=s.result?.contacts??[]
 const show=(id:string)=>s.visibility[data.parts.find(p=>p.id===id)!.arch]
 if(s.contacts)for(const hit of contacts){
  if(!show(hit.a)||!show(hit.b)||hit.distance>=.05)continue
  const pos=scene.project(new Vector3(...hit.point))
  dot(pos,'#142330bb',6);dot(pos,color[status(hit)],4)
 }
 const pending:HTMLElement[]=[]
 if(s.pins)for(const arch of ['upper','lower'] as const){
  if(!s.visibility[arch])continue
  const row=contacts.filter(hit=>hit.kind==='adjacent'&&data.parts.find(p=>p.id===hit.a)?.arch===arch)
   .map(hit=>({hit,pos:scene.project(new Vector3(...hit.point))})).sort((a,b)=>a.pos[0]-b.pos[0])
  const dx=Math.min(62,(w-56)/Math.max(1,row.length-1))
  row.forEach(({hit,pos},i)=>{
   const key=`${hit.a}:${hit.b}`,planned=s.plan.ipr[key]||0
   const atStage=planned?Math.round((s.plan.iprAt?.[key]??0)*s.plan.stages):null
   const x=w/2+dx*(i-(row.length-1)/2)
   const y=arch==='upper'?83+(dx<44?i%2*33:0):h-75-(dx<44?i%2*33:0)
   line([x,y],pos,'#c7dce677');dot(pos,color[status(hit)])
   const btn=document.createElement('button')
   btn.className='diamond';btn.style.left=x+'px';btn.style.top=y+'px'
   btn.style.borderColor=color[status(hit)]
   btn.style.color=planned?color.plan:'white'
   const name=[hit.a,hit.b].map(id=>numberLabel(id,universal)).join('–')
   btn.title=`${name} · IPR ${planned.toFixed(2)} mm${atStage!==null?` @ stage ${atStage}`:''} · ${hit.intersects?'surface intersection':hit.distance.toFixed(3)+(data.illustrative?' units':' mm')}`
   const label=document.createElement('span');label.textContent=planned?planned.toFixed(2):'0'
   btn.append(label);btn.onclick=()=>props.onPair(key)
   pending.push(btn)
  })
 }
 pins.replaceChildren(...pending)
 const marks=s.landmarks.map(mark=>scene.world(mark))
 const projected=marks.map(m=>scene.project(m))
 if(projected.length===2){
  const [a,b]=projected
  line(a,b,'#ffde79',1.8)
  const x=(a[0]+b[0])/2,y=(a[1]+b[1])/2-15
  c.fillStyle='#12202b';c.fillRect(x-41,y-10,82,20)
  c.fillStyle='#ffe698';c.fillText(`${marks[0].distanceTo(marks[1]).toFixed(2)} ${data.illustrative?'u':'mm'}`,x,y)
 }
 for(const pos of projected)dot(pos,'#ffe192',4)
}
