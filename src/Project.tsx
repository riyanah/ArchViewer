import {useState,type ReactNode} from 'react'
import {X} from 'lucide-react'
import {Euler,Matrix4,Quaternion,Vector3} from 'three'
import {download,labels,pose,type Case} from './case'
import {numberLabel,progress} from './planning'
import type {Plan} from './types'
import {fingerprint,encodePlan,decodePlan,loadLocal,saveLocal,deleteLocal} from './storage'

export function Modal({title,close,children}:{title:string,close:()=>void,children:ReactNode}){
 return <dialog className="modal" ref={node=>{if(node&&!node.open)node.showModal()}} onCancel={close}>
 <div className="row"><strong>{title}</strong><button title="Close" onClick={close}><X/></button></div>
 {children}</dialog>
}
export function Project({data,plan,stage,modal,close,restore,universal,notice,loadMaps}:{
 data:Case,plan:Plan,stage:number,modal:string,close:()=>void,restore:(p:Plan)=>void,universal:boolean,notice:(msg:string)=>void,loadMaps:(file:File)=>Promise<void>
}){
 const [password,setPassword]=useState('')
 const [error,setError]=useState('')
 const [busy,setBusy]=useState(false)
 const [confirm,setConfirm]=useState(false)
 const unit=data.illustrative?'units':'mm'
 async function run(action:(hash:string)=>Promise<void>){
  setBusy(true)
  try{await action(await fingerprint(data.parts));close()}
  catch(err){setError(String(err))}
  finally{setBusy(false)}
 }
 const matrices=pose(data,plan,stage)
 const info=Object.entries(plan.moves).map(([id,move])=>{
  const f=progress(move,stage/plan.stages)
  const frame=data.axes[id],point=frame.center
  const displacement=point.distanceTo(point.clone().applyMatrix4(matrices[id]))
  const q=new Quaternion().setFromRotationMatrix(matrices[id])
  const angle=q.angleTo(new Quaternion())*180/Math.PI
  return [numberLabel(id,universal),...[...move.translation.map(x=>x*f),...move.rotation.map(x=>x*f),displacement,angle].map(x=>x.toFixed(3)),move.locked?'Yes':'No']
 })
 const headers=['Tooth',...labels,'Δ center','Δ angle','Locked']
 function report(){
  const iprRows=Object.entries(plan.ipr).map(([pair,mm])=>[pair,mm,plan.iprAt?.[pair]!==undefined?Math.round((plan.iprAt[pair]??0)*plan.stages):''])
  const rows=[['ArchViewer geometric research plan — not clinical advice'],[data.illustrative?'Illustrative model, unscaled':'Scan geometry, user-declared scale',unit,'degrees'],['Stage',stage,'of',plan.stages],headers,...info,[],['Planned IPR only (FDI pair)','mm','At stage'],...iprRows,[],['Attachment FDI','X','Y','Z'],...Object.entries(plan.attachments).map(([id,a])=>[id,...a.point])]
  download(new Blob([rows.map(row=>row.join(',')).join('\r\n')],{type:'text/csv'}),'ArchViewer-report.csv')
 }
 return <Modal title={modal} close={close}>
 {modal==='Movement table'?<>
 <p>Stage {stage.toFixed(1)} / {plan.stages} · Local channels ({unit}, degrees) · Δ is actual rigid displacement from baseline.</p>
 <div className="scroll"><table><thead><tr>{headers.map(h=><th key={h}>{h}</th>)}</tr></thead>
 <tbody>{info.map(row=><tr key={row[0]}>{row.map((cell,i)=><td key={i}>{cell}</td>)}</tr>)}</tbody></table></div>
 <button className="solid" onClick={report}>Export CSV report</button>
 </>:modal==='About ArchViewer'?<>
 <p>Research visualization only. No clinical validation, biological prediction, root modeling or safety assessment. Static surface tests cannot establish functional occlusion. Gingival motion and tooth axes are estimates.</p>
 <p>Reference model: <a href="https://www.blendswap.com/blends/view/77173" target="_blank" rel="noreferrer">Human Teeth by b2przemo</a>, <a href="https://creativecommons.org/licenses/by/3.0/" target="_blank" rel="noreferrer">CC BY 3.0</a>. Repositioned, resized, textured and animated. Palate illustrative. Unit scale and bite not measured.</p>
 <p>Left drag to orbit, right drag to pan, scroll to zoom. Shift-click teeth to group. Enter commits a number. Ctrl/⌘ Z undoes; Shift + Ctrl/⌘ Z redoes. Use Space for playback and arrow keys for staging.</p>
 <p>Photos and enamel maps are visual references only. They do not establish physical dimensions. No patient data is sent to a server.</p>
 </>:<>
 <h3>Portable plan</h3>
 <p>Open the same geometry first. Plans contain a geometry fingerprint, movements, IPR and attachment coordinates. Downloads are not encrypted. Keep patient files private.</p>
 <div className="row">
 <button disabled={busy} onClick={()=>run(async hash=>download(new Blob([await encodePlan(plan,hash)],{type:'application/json'}),'ArchViewer-plan.json'))}>Export JSON</button>
 <label className="file">Open JSON<input type="file" accept=".json" onChange={e=>{const file=e.target.files?.[0];if(file)run(async hash=>{if(file.size>2000000)throw Error('Plan too large');restore(await decodePlan(await file.text(),hash,data.parts))})}}/></label>
 <button onClick={report}>CSV report</button></div>
 <h3>Encrypted local copy</h3>
 <p>One save per baseline in this browser. Saving replaces the previous copy. Keep your passphrase; it cannot be recovered.</p>
 <input type="password" placeholder="Passphrase" autoComplete="off" value={password} onChange={e=>setPassword(e.target.value)}/>
 <div className="row">
 <button className="solid" disabled={busy||!password} onClick={()=>run(async hash=>{await saveLocal(await encodePlan(plan,hash),hash,password);notice('Encrypted copy saved locally')})}>Save locally</button>
 <button disabled={busy||!password} onClick={()=>run(async hash=>restore(await decodePlan(await loadLocal(hash,password),hash,data.parts)))}>Restore</button>
 <button disabled={busy} onClick={()=>confirm?run(async hash=>{await deleteLocal(hash);notice('Local copy deleted')}):setConfirm(true)}>{confirm?'Confirm deletion':'Delete local copy'}</button>
 </div>
 {data.illustrative&&<p><label className="file">Load legacy enamel maps<input type="file" accept=".html" onChange={e=>{const f=e.target.files?.[0];if(f)run(()=>loadMaps(f))}}/></label></p>}
 {error&&<p role="alert">{error}</p>}
 </>}
 </Modal>
}
