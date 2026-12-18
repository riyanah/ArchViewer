import {lazy,Suspense,useEffect,useMemo,useRef,useState,type CSSProperties,type ReactNode} from 'react'
import {createRoot} from 'react-dom/client'
import {ArrowLeftRight,Box,Camera,ChevronLeft,ChevronRight,ChevronsLeft,ChevronsRight,Columns2,Diamond,Focus,FolderOpen,Image,Info,Layers2,Maximize,Minus,MousePointer2,Move3D,Orbit,Pause,Play,Plus,Redo2,Rotate3D,Ruler,Save,Scan,ShieldCheck,Square,Undo2,Waypoints,X} from 'lucide-react'
import {Vector3,type Matrix4} from 'three'
import {Analyzer,type Result} from './analysis'
import {createCase,download,location,pose,views,type Case,type Display,type Landmark,type Mode,type Overlay,type Pose,type Tool,type View} from './case'
import type {Move,Plan} from './types'
import {fromMatrix} from './planning'
import type {DentalScene,RenderState} from './scene'
import {Viewport} from './Viewport'
import {Inspector,Numeric} from './Inspector'
import {Project} from './Project'
import {PhotoFlow, type PhotoComplete} from './intake/PhotoFlow'
import type {PhotoSignals} from './intake/estimate'
import {photoViews, type PhotoSet} from './intake/views'
import {iprTotals,stageMarkers,stageSnapshot} from './stages'
import './style.css'

const ImportDialog=lazy(()=>import('./import/Dialog'))
const modes:Mode[]=['Clinical CAD','Photorealistic','Original scan']
const actions=[['Select',MousePointer2],['Translate',Move3D],['Rotate',Rotate3D],['Measure',Ruler],['Attachment',Square]] as const
const both={upper:true,lower:true}
function Btn({name,active,click,children,disabled=false,cls=''}:{name:string;active?:boolean;click:()=>void;children:ReactNode;disabled?:boolean;cls?:string}){
 return <button type="button" aria-label={name} title={name} aria-pressed={active} disabled={disabled} onClick={click} className={cls}>{children}</button>
}
function ArchIcon({lower=false}:{lower?:boolean}){
 return <svg viewBox="0 0 24 24" className={lower?'flip':''} fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round">
 <path d="M2 16V9C6 4 18 4 22 9V16L17 18H7Z"/>
 <path d="M2 12L7 14L12 13L17 14L22 12M7 14V18M12 13V18M17 14V18"/></svg>
}
function Brand(){
 return <div className="brand"><svg viewBox="0 0 34 34" fill="none" stroke="currentColor" strokeWidth="3.2" strokeLinecap="round">
 <path d="M3 27C3 13 8 4 17 4S31 13 31 27"/>
 <path d="M9 27C9 17 12 10 17 10S25 17 25 27M10 22H24"/></svg>ArchViewer</div>
}
function useAnalysis(data:Case,transforms:Pose,heat:boolean,paused:boolean,notice:(s:string)=>void){
 const analyzer=useRef<Analyzer|null>(null)
 const [latest,set]=useState<{transforms:Pose,result:Result}>()
 useEffect(()=>{
  const service=new Analyzer(data.parts,data.registered);analyzer.current=service
  return ()=>service.dispose()
 },[data])
 useEffect(()=>{
  if(paused)return
  let live=true
  const timer=setTimeout(()=>analyzer.current!.analyze(transforms,heat).then(result=>{
   if(live)set({transforms,result})
  }).catch(e=>{if(live)notice(String(e))}),130)
  return ()=>{live=false;clearTimeout(timer)}
 },[data,transforms,heat,paused])
 return latest?.transforms===transforms?latest.result:undefined
}
function Workstation({data,load,photos,estimate,summary,onNewPhotoCase}:{data:Case;load:(d:Case)=>void;photos?:PhotoSet;estimate?:PhotoSignals;summary?:string[];onNewPhotoCase?:()=>void}){
 const [history,setHistory]=useState({past:[] as Plan[],plan:data.plan,future:[] as Plan[]})
 const {plan,past,future}=history
 const [selected,select]=useState<string[]>(Object.keys(data.axes).slice(0,1))
 const [universal,setUniversal]=useState(false)
 const [modal,setModal]=useState('')
 const [notice,setNotice]=useState('')
 const [stage,setStage]=useState(0)
 const [playing,play]=useState(false)
 const [preset,setPreset]=useState<{view:View}>({view:'Front'})
 const [visibility,setVisibility]=useState({...both,upper:data.parts.some(p=>p.arch==='upper'),lower:data.parts.some(p=>p.arch==='lower')&&(data.registered||!data.parts.some(p=>p.arch==='upper'))})
 const [gums,setGums]=useState(true)
 const [projection,setProjection]=useState(true)
 const [mode,setMode]=useState<Mode>(data.illustrative?'Photorealistic':'Original scan')
 const [tool,setTool]=useState<Tool>('Select')
 const [tab,setTab]=useState(false)
 const [pins,setPins]=useState(false)
 const [contacts,setContacts]=useState(false)
 const [pair,setPair]=useState('')
 const [overlay,setOverlay]=useState<Overlay>('None')
 const [landmarks,setLandmarks]=useState<Landmark[]>([])
 const [attachments,setAttachments]=useState(true)
 const [gap,setGap]=useState(0)
 const [comparison,compare]=useState<'Off'|'Overlay'|'Split'>('Off')
 const [other,setOther]=useState(0)
 const [photo,setPhoto]=useState('')
 const [showFindings,setShowFindings]=useState(!!estimate)
 const [showStageTip,setShowStageTip]=useState(!!photos)
 const [showStrip,setShowStrip]=useState(!!photos)
 const scene=useRef<DentalScene|null>(null),peer=useRef<DentalScene|null>(null)
 const transforms=useMemo(()=>pose(data,plan,stage),[data,plan.moves,plan.stages,stage])
 const referencePose=useMemo(()=>pose(data,plan,other),[data,plan.moves,plan.stages,other])
 const result=useAnalysis(data,transforms,overlay==='Occlusion',playing,setNotice)
 const secondary=useAnalysis(data,referencePose,overlay==='Occlusion',comparison!=='Split'||!contacts&&overlay!=='Occlusion',setNotice)
 const unit=data.illustrative?'u':'mm'
 const has=(arch:string)=>data.parts.some(p=>p.arch===arch)
 const split=comparison==='Split'
 const original=mode==='Original scan'
 const canBite=data.registered&&has('upper')&&has('lower')
 const showTime=(v:number)=>Math.min(plan.stages,Math.max(0,v))
 function jump(n:number){
  play(false);setStage(showTime(n))
  if(n>0&&original)setMode('Photorealistic')
  if(n!==plan.stages&&(tool==='Translate'||tool==='Rotate'))setTool('Select')
 }
 function chooseMode(m:Mode){
  setMode(m)
  if(m==='Original scan'){
   jump(0);setTool('Select');compare('Off');setGap(0);setOverlay('None');setLandmarks([])
  }
 }
 function commit(next:Plan){
  if(next===plan)return
  setHistory({past:[...past.slice(-79),plan],plan:next,future:[]})
  setOther(v=>Math.min(v,next.stages));setStage(v=>Math.min(v,next.stages))
  play(false)
 }
 function undo(redo=false){
  const p=redo?future[0]:past.at(-1)
  if(!p)return
  setHistory(redo?{past:[...past,plan],plan:p,future:future.slice(1)}:{past:past.slice(0,-1),plan:p,future:[plan,...future]})
  setStage(v=>Math.min(v,p.stages));setOther(v=>Math.min(v,p.stages));play(false)
 }
 function target(next:Plan){
  commit(next)
  if(next.moves!==plan.moves)jump(plan.stages)
 }
 function edit(id:string,patch:Partial<Move>){
  const m=plan.moves[id]
  if(!m||m.locked)return
  target({...plan,moves:{...plan.moves,[id]:{...m,...patch}}})
 }
 function chooseTool(next:Tool){
  if(next!=='Measure')setLandmarks([])
  setTool(next);setGap(0)
  if(next==='Translate'||next==='Rotate'){
   jump(plan.stages);setTab(false)
   if(selected.length!==1)setNotice('Select one unlocked tooth to manipulate its target')
  }
  if(next==='Attachment'){setAttachments(true);if(original)setMode('Photorealistic')}
 }
 function pick(mark:Landmark,group:boolean){
  const id=mark.id
  if(tool==='Measure'){setLandmarks(list=>list.length===1?[...list,mark]:[mark]);return}
  if(!plan.moves[id])return
  select(group?selected.includes(id)?selected.filter(t=>t!==id):[id,...selected]:[id]);setTab(false)
  if(tool==='Attachment'&&!plan.moves[id].locked){
   const items={...plan.attachments}
   if(items[id])delete items[id];else items[id]={point:mark.point,normal:mark.normal}
   commit({...plan,attachments:items})
  }
 }
 function onEdit(id:string,m:Matrix4){
  const {translation,rotation}=fromMatrix(data.axes[id],m,plan.moves[id].pivot)
  edit(id,{translation,rotation})
 }
 function onPair(key:string){
  setPair(key);setTab(true)
  requestAnimationFrame(()=>{
   const row=document.getElementById('pair-'+key)
   row?.scrollIntoView({block:'center'})
   row?.querySelector('input')?.focus()
  })
 }
 function camera(view:View){
  if(view.includes('occlusal'))setVisibility({upper:view.startsWith('Upper'),lower:view.startsWith('Lower')})
  else if(data.registered)setVisibility({upper:has('upper'),lower:has('lower')})
  setPreset({view})
 }
 function toggleArch(arch:'upper'|'lower'){
  const opposite=arch==='upper'?'lower':'upper'
  if(visibility[arch]&&!visibility[opposite])return
  setVisibility({...visibility,[arch]:!visibility[arch],[opposite]:data.registered&&visibility[opposite]})
  setPreset({view:preset.view.includes('occlusal')?'Front':preset.view})
 }
 function togglePlay(){
  if(playing){jump(Math.round(stage));return}
  if(original)setMode('Photorealistic')
  if(stage>=plan.stages)setStage(0)
  chooseTool('Select');play(true)
 }
 useEffect(()=>{
  if(!playing)return
  let frame=0
  const begin=performance.now()
  function tick(now:number){
   const next=stage+(now-begin)/480
   setStage(Math.min(plan.stages,next))
   if(next<plan.stages)frame=requestAnimationFrame(tick);else play(false)
  }
  frame=requestAnimationFrame(tick)
  return ()=>cancelAnimationFrame(frame)
 },[playing])
 useEffect(()=>{
  if(!notice)return
  const timer=setTimeout(()=>setNotice(''),5000)
  return ()=>clearTimeout(timer)
 },[notice])
 useEffect(()=>()=>{if(photo)URL.revokeObjectURL(photo)},[photo])
 useEffect(()=>{setShowFindings(!!estimate)},[estimate])
 useEffect(()=>{setShowStageTip(!!photos)},[photos])
 useEffect(()=>{
  function key(e:KeyboardEvent){
   if(modal||(e.target as HTMLElement).matches('input, select, textarea'))return
   if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='z'){e.preventDefault();undo(e.shiftKey)}
   else if(e.key==='ArrowRight')jump(Math.floor(stage)+1)
   else if(e.key==='ArrowLeft')jump(Math.ceil(stage)-1)
   else if(e.key===' '&&!(e.target instanceof HTMLButtonElement)){e.preventDefault();togglePlay()}
   else if(e.key==='Escape'){
    if(photo){setPhoto('');return}
    if(showStrip&&photos){setShowStrip(false);return}
    if(showFindings&&estimate){setShowFindings(false);return}
    if(showStageTip){setShowStageTip(false);return}
    chooseTool('Select')
   }
  }
  window.addEventListener('keydown',key);return ()=>window.removeEventListener('keydown',key)
 })
 function screenshot(){
  const canvas=document.createElement('canvas')
  const list=[...document.querySelectorAll<HTMLCanvasElement>('canvas.model')]
  canvas.width=list.reduce((w,c)=>w+c.width,0);canvas.height=list[0].height
  const ctx=canvas.getContext('2d')!
  let offset=0
  list.forEach((c,i)=>{
   ;(i?peer:scene).current?.draw()
   ctx.drawImage(c,offset,0);ctx.drawImage(c.nextElementSibling as HTMLCanvasElement,offset,0,c.width,c.height)
   ctx.font='14px system-ui';ctx.fillStyle='#fff'
   ctx.fillText(`${data.illustrative?'Illustrative · unscaled':'Imported scan'}   /   Stage ${i?other:stage.toFixed(1)}   /   Research only`,offset+22,32)
   offset+=c.width
  })
  canvas.toBlob(b=>{if(b)download(b,'ArchViewer.png')})
 }
 const state:RenderState={mode,projection,visibility,gums,tool,selected,overlay,pins,contacts,landmarks,attachments,gap,result,plan,transforms,comparison:comparison==='Overlay'?referencePose:undefined}
 const points=landmarks.map(m=>location(m,transforms))
 const d=points[1]?.clone().sub(points[0])
 const ipr=()=>{setPins(!pins);setGap(0);if(!pins)setTab(true)}
 const viewProps={data,preset,universal,onPick:pick,onPair,onEdit}
 const collisionCount=result?.contacts.filter(c=>c.intersects).length
 const ticks=Array.from({length:Math.min(20,plan.stages)+1},(_,i)=>Math.round(i*plan.stages/Math.min(20,plan.stages)))
 const snap=stageSnapshot(plan,stage)
 const markers=stageMarkers(plan)
 const iprSum=iprTotals(plan,data)
 return <main className="workstation">
  <header className="topbar">
   <Brand/><span className="divider"/>
   <strong>{photos?'Photo case review':data.illustrative?'Reference dentition':'Local scan'}</strong>
   <span className={data.illustrative||photos?'badge':'badge scan'}>{photos?'Estimated from photos · illustrative':data.illustrative?'Illustrative · unscaled':canBite?'Registered · mm':'Scan · mm'}</span>
   <span className="spacer"/>
   <span className="local"><ShieldCheck/>Local only</span><span className="divider"/>
   {onNewPhotoCase&&<Btn name="New photo case" click={onNewPhotoCase}><Camera/>New photo case</Btn>}
   <Btn name="Import scans" click={()=>setModal('Import')}><FolderOpen/>Import</Btn>
   <Btn name="Save & export" cls="primary" click={()=>setModal('Save & export')}><Save/>Save & export</Btn>
   <Btn name="About ArchViewer" click={()=>setModal('About ArchViewer')}><Info/></Btn>
  </header>
  <div className="toolbar">
   <Btn name="Undo" disabled={!past.length} click={()=>undo()}><Undo2/></Btn>
   <Btn name="Redo" disabled={!future.length} click={()=>undo(true)}><Redo2/></Btn>
   <span className="divider"/>
   {actions.map(([name,Icon])=><Btn key={name} name={name} active={tool===name} click={()=>chooseTool(tool===name?'Select':name)}><Icon/><span>{name}</span></Btn>)}
   <span className="divider"/>
   <Btn name="IPR" active={pins} click={ipr}><Diamond/>IPR</Btn>
   <Btn name="Contact markers" active={contacts} click={()=>{setContacts(!contacts);setGap(0)}}><Waypoints/>Contacts</Btn>
   <span className="spacer"/>
   <select aria-label="Surface analysis" value={overlay} onChange={e=>{setOverlay(e.target.value as Overlay);setGap(0);if(original)setMode('Photorealistic')}}>
    <option value="None">Surface analysis</option><option>Displacement</option><option disabled={!canBite}>Occlusion</option>
   </select>
   <select aria-label="Material" value={mode} onChange={e=>chooseMode(e.target.value as Mode)}>
    {modes.map(m=><option value={m} key={m}>{m==='Original scan'&&data.illustrative?'Source model':m}</option>)}
   </select>
   <Btn name="Screenshot" click={screenshot}><Camera/></Btn>
  </div>
  <div className="workarea">
  <div className="workspace">
   <div className="viewport">
    <Viewport {...viewProps} scene={scene} peer={peer} state={state} caption={split?`Stage ${+stage.toFixed(1)}`:undefined}/>
    {split&&<Viewport {...viewProps} scene={peer} peer={scene} state={{...state,result:secondary,transforms:referencePose,pins:false,tool:'Select',selected:[],landmarks:[]}} onPick={()=>{}} caption={`Stage ${other} · Reference`}/>}
    <div className="presets rail">
     {views.map(v=><Btn key={v} name={v} active={preset.view===v} disabled={v.includes('occlusal')&&!has(v.split(' ')[0].toLowerCase())} click={()=>camera(v)}>
      {v==='Upper occlusal'?'Upper':v==='Lower occlusal'?'Lower':v}</Btn>)}
    </div>
    <div className="visibility rail">
     <Btn name="Upper arch" active={visibility.upper} disabled={!has('upper')} click={()=>toggleArch('upper')}><ArchIcon/></Btn>
     <Btn name="Lower arch" active={visibility.lower} disabled={!has('lower')} click={()=>toggleArch('lower')}><ArchIcon lower/></Btn>
     <Btn name="Gingiva" active={gums} click={()=>setGums(!gums)}><Layers2/></Btn>
     <Btn name="Show attachments" active={attachments} click={()=>setAttachments(!attachments)}><Square/></Btn>
    </div>
    <div className="navigation rail">
     <Btn name="Zoom in" click={()=>scene.current?.zoom(1.2)}><Plus/></Btn>
     <Btn name="Zoom out" click={()=>scene.current?.zoom(1/1.2)}><Minus/></Btn>
     <Btn name="Fit view" click={()=>setPreset({...preset})}><Maximize/></Btn>
     <Btn name={projection?'Switch to orthographic':'Switch to perspective'} active={!projection} click={()=>setProjection(!projection)}>{projection?<Box/>:<Scan/>}</Btn>
    </div>
    {estimate&&summary&&showFindings&&<aside className="photo-findings" aria-label="Photo-derived plan cues">
      <header className="overlay-head">
       <strong>Estimated from photos</strong>
       <Btn name="Close findings" cls="overlay-close" click={()=>setShowFindings(false)}><X/></Btn>
      </header>
      <ul className="photo-summary">{summary.map(s=><li key={s}>{s}</li>)}</ul>
      <ul>{estimate.findings.map(f=><li key={f}>{f}</li>)}</ul>
     </aside>}
    {photo?<div className="photo"><img src={photo} alt="Local reference only"/><Btn name="Close reference" cls="overlay-close" click={()=>setPhoto('')}><X/></Btn></div>:null}
    <div className="viewInfo">
     {photos&&!photo&&stage===0&&showStageTip&&<div className="tip">ClinCheck-style results · Stage 0 preserves estimated pretreatment · Geometry tuned from photo cues · still illustrative / non-metric<button type="button" className="overlay-close" aria-label="Dismiss tip" onClick={()=>setShowStageTip(false)}><X/></button></div>}
     {notice&&<div role="status">{notice}</div>}
     {tool==='Measure'&&<div>{d?`Width |ΔX| ${Math.abs(d.x).toFixed(2)} · Vertical ΔY ${d.y.toFixed(2)} · AP ΔZ ${d.z.toFixed(2)} ${unit}`:'Pick two surface landmarks · lower then upper incisal edge for bite offsets'}</div>}
     {tool==='Attachment'&&<div>Click a tooth surface to place or remove a planning attachment</div>}
     {overlay==='Occlusion'&&<div className="legend"><i/> &lt;0 · 0.05 · 0.25 · 0.5 {unit} to opposing arch · sign from nearest face</div>}
     {overlay==='Displacement'&&<div className="legend displacement"><i/> Point displacement from baseline · 0 to 3+ {unit}</div>}
     {contacts&&<div><span className="overlap">● Intersection</span>　<span className="near">● Gap &lt; 0.05 {unit}</span></div>}
     {gap>0&&<div>Display separation only · {gap} {unit}</div>}
    </div>
    <div className="viewBottom">
     <label className="reference" title="Local photograph · visual reference only"><Image/>Reference<input type="file" accept="image/jpeg,image/png,image/webp" onChange={e=>{const f=e.target.files?.[0];if(f)setPhoto(URL.createObjectURL(f));e.target.value=''}}/></label>
     {canBite&&<label>Open bite <input aria-label="Display separation" type="range" value={gap} min="0" max="14" step=".5" disabled={pins||contacts||overlay!=='None'||tool!=='Select'||original||!visibility.upper||!visibility.lower} onChange={e=>setGap(+e.target.value)}/></label>}
    </div>
   </div>
   <section className="timeline">
    {photos&&showStrip&&<div className="photo-case-strip" aria-label="Submitted clinical photographs">
      {photoViews.map(v=><button key={v.id} type="button" aria-pressed={photo===photos[v.id]} title={`${v.label} · ${v.hint}`} onClick={()=>setPhoto(photo===photos[v.id]?'':photos[v.id])}>
        <img src={photos[v.id]} alt={v.label}/><span>{v.label}</span>
      </button>)}
      {estimate&&!showFindings&&<button type="button" className="strip-findings" title="Show photo estimate findings" onClick={()=>setShowFindings(true)}>Findings</button>}
      <Btn name="Hide photos" cls="strip-hide" click={()=>setShowStrip(false)}><X/></Btn>
     </div>}
    <div className="row">
     <strong>Stage <b>{String(Math.round(stage)).padStart(2,'0')}</b> <span>/ {plan.stages}</span></strong>
     {photos&&!showStrip&&<Btn name="Show photos" click={()=>setShowStrip(true)}><Image/>Photos</Btn>}
     <span className="stage-meta" title="Active moves and scheduled IPR at this stage">{snap.active.length} moving · {snap.starting.length?`${snap.starting.length} start · `:''}{snap.ending.length?`${snap.ending.length} end · `:''}{iprSum.count?`IPR ${iprSum.total.toFixed(2)} mm`:'no IPR'}</span>
     <span className="spacer"/>
     {comparison!=='Off'&&<label>Compare with <Numeric title="Comparison stage" min={0} max={plan.stages} value={other} onChange={v=>setOther(Math.round(v))} digits={0} step={1}/></label>}
     <Btn name="Superimpose" active={comparison==='Overlay'} click={()=>{compare(comparison==='Overlay'?'Off':'Overlay');if(original)setMode('Photorealistic')}}><Layers2/>Superimpose</Btn>
     <Btn name="Split view" active={split} click={()=>{compare(split?'Off':'Split');if(original)setMode('Photorealistic')}}><Columns2/>Split</Btn>
     <span className="divider"/>
     <label>Stages <Numeric title="Total stages" min={1} max={1000} digits={0} value={plan.stages} step={1} onChange={n=>{commit({...plan,stages:Math.round(n)});setStage(Math.round(stage*Math.round(n)/plan.stages))}}/></label>
    </div>
    <div className="row playback">
     <Btn name="Initial" click={()=>jump(0)}><ChevronsLeft/></Btn><Btn name="Previous" click={()=>jump(Math.ceil(stage)-1)}><ChevronLeft/></Btn>
     <Btn name={playing?'Pause':'Play'} cls="play" click={togglePlay}>{playing?<Pause/>:<Play/>}</Btn>
     <Btn name="Next" click={()=>jump(Math.floor(stage)+1)}><ChevronRight/></Btn><Btn name="Final" click={()=>jump(plan.stages)}><ChevronsRight/></Btn>
     <div className="track" style={{'--progress':`${stage/plan.stages*100}%`} as CSSProperties}>
      <input aria-label="Treatment stage" type="range" min={0} max={plan.stages} step={1} value={stage} onChange={e=>jump(+e.target.value)}/>
      <ol className="markers" aria-label="Stage activity markers">
       {markers.map(m=><li key={`${m.kind}-${m.stage}-${m.label}`} style={{left:`${100*m.stage/plan.stages}%`}} className={m.kind} title={m.label}/>)}
      </ol>
      <div>{ticks.map(n=><button key={n} style={{left:`${100*n/plan.stages}%`}} className={n<=stage?'past':''} onClick={()=>jump(n)}>{n===0?'Start':n===plan.stages?'Final':n}</button>)}</div>
     </div>
    </div>
   </section>
  </div>
  <Inspector data={data} plan={plan} edit={edit} commit={target} stage={stage} selected={selected} select={select} universal={universal} setUniversal={setUniversal} table={()=>setModal('Movement table')} contacts={tab} setContacts={setTab} result={result} showPins={pins} togglePins={ipr} pair={pair} setPair={setPair}/>
  </div>
  <footer className="statusbar">
   <span><i/> {Object.keys(data.axes).length} teeth</span>
   <button onClick={()=>setTab(true)}>{playing?'Analysis paused':collisionCount===undefined?'Analyzing surfaces…':`${collisionCount} surface intersections`}</button>
   <span>{projection?'Perspective':'Orthographic'}</span><span className="spacer"/>
   <span>Research use only · Geometric simulation, not a clinical prediction</span>
  </footer>
  {modal==='Import'?<Suspense fallback={<div>Opening import…</div>}><ImportDialog onClose={()=>setModal('')} onLoad={(parts,registered)=>load(createCase(parts,registered))}/></Suspense>:modal&&<Project {...{data,plan,stage,modal,universal}} close={()=>setModal('')} restore={commit} notice={setNotice} loadMaps={async f=>{await scene.current?.loadMaps(f);await peer.current?.loadMaps(f);setMode('Photorealistic')}}/>}
 </main>
}
function App(){
 const [session,setSession]=useState<{phase:'intake'}|{phase:'results';data:Case;serial:number;photos:PhotoSet;estimate:PhotoSignals;summary:string[]}>({phase:'intake'})
 if(session.phase==='intake'){
  return <PhotoFlow onComplete={(result:PhotoComplete)=>setSession({phase:'results',data:result.data,serial:0,photos:result.photos,estimate:result.estimate,summary:result.summary})}/>
 }
 return <Workstation
  key={session.serial}
  data={session.data}
  photos={session.photos}
  estimate={session.estimate}
  summary={session.summary}
  onNewPhotoCase={()=>setSession({phase:'intake'})}
  load={data=>setSession({...session,data,serial:session.serial+1})}
 />
}
createRoot(document.getElementById('app')!).render(<App/>)
