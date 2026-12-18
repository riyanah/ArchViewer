import { Matrix4, Vector3 } from 'three'
import { blankMove, frames, fromMatrix, matrix } from './planning'
import { sample } from './sample.js'
import type { Arch, Part, Plan, XYZ } from './types'
import type { Result } from './analysis'

export function createCase(parts:Part[],registered:boolean,targets?:Record<string,Matrix4>){
 const axes=frames(parts)
 const moves=Object.fromEntries(Object.entries(axes).map(([id,frame])=>[id,targets?.[id]?fromMatrix(frame,targets[id]):blankMove()]))
 const plan:Plan={moves,stages:20,attachments:{},ipr:{},iprAt:{}}
 return {parts,registered,illustrative:!!targets,axes,plan}
}
export type Case=ReturnType<typeof createCase>
export function reference(fit?:Record<Arch,{offsetScale:number,widthBias:number}>){
 const {parts,targets}=sample(fit) as {parts:Part[],targets:Record<string,Matrix4>}
 return createCase(parts,true,targets)
}
export function pose(data:Case,plan:Plan,stage:number,isolated?:string):Record<string,Matrix4>{
 if(isolated)return {[isolated]:matrix(data.axes[isolated],plan.moves[isolated],stage/plan.stages)}
 return Object.fromEntries(Object.entries(data.axes).map(([id,frame])=>[id,matrix(frame,plan.moves[id],stage/plan.stages)]))
}
export type Pose=ReturnType<typeof pose>
export type Landmark={id:string, point:XYZ,normal:XYZ}
export function location(mark:Landmark,transforms:Pose){
 const v=new Vector3(...mark.point)
 return transforms[mark.id]?v.applyMatrix4(transforms[mark.id]):v
}
export const views=['Front','Right','Left','Upper occlusal','Lower occlusal','Posterior'] as const
export type View=typeof views[number]
export type Mode='Fast preview'|'Clinical CAD'|'Photorealistic'|'Original scan'
export type Tool='Select'|'Translate'|'Rotate'|'Measure'|'Attachment'
export type Overlay='None'|'Displacement'|'Occlusion'
export interface Display {
 visibility:Record<Arch,boolean>
 gums:boolean
 mode:Mode
 projection:boolean
 tool:Tool
 selected:string[]
 overlay:Overlay
 pins:boolean
 contacts:boolean
 attachments:boolean
 landmarks:Landmark[]
 result?:Result
 gap:number
}
export const labels=['Mesial / distal','Buccal / lingual','Extrusion / intrusion','Rotation','Tip','Torque']
export function toothName(id:string){
 return ['','Central incisor','Lateral incisor','Canine','First premolar','Second premolar','First molar','Second molar','Third molar'][Number(id[1])]
}
export function archOrder(arch:Arch){
 const q=arch==='upper'?[1,2]:[4,3]
 return Array.from({length:16},(_,i)=>`${q[+(i>7)]}${i>7?i-7:8-i}`)
}
export function adjacent(data:Case){
 return (['upper','lower'] as const).flatMap(arch=>{
  const row=archOrder(arch).filter(id=>data.axes[id])
  return row.slice(1).map((b,i)=>({a:row[i],b,arch,key:`${row[i]}:${b}`}))
 })
}
export function download(blob:Blob,filename:string){
 const a=document.createElement('a')
 a.href=URL.createObjectURL(blob);a.download=filename;a.click()
 setTimeout(()=>URL.revokeObjectURL(a.href),30000)
}
