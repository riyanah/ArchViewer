import {memo,useState,type ReactNode} from 'react'
import {ArrowLeftRight,ArrowUpDown,Axis3D,ChevronDown,ChevronRight,LockKeyhole,LockKeyholeOpen,MoveDiagonal,RotateCcw,RotateCw,Table2,Undo2} from 'lucide-react'
import {adjacent,archOrder,labels,toothName,type Case} from './case'
import {applyTool,blankMove,numberLabel,tools} from './planning'
import {filterContacts,iprTotals,rankContacts,stageSnapshot,suggestIprFromContacts,type ContactFilter} from './stages'
import type {Plan,Move} from './types'
import type {Result} from './analysis'
import {status} from './Viewport'

export function Numeric({value,step=.1,onChange,title,disabled,min=-Infinity,max=Infinity,digits=2}:{value:number,step?:number,onChange:(v:number)=>void,title:string,disabled?:boolean,min?:number,max?:number,digits?:number}){
 const [draft,setDraft]=useState<string>()
 return <input type="number" step={step} min={Number.isFinite(min)?min:undefined} max={Number.isFinite(max)?max:undefined}
  value={draft??(Math.abs(value)<.00001?0:value).toFixed(digits)} disabled={disabled} aria-label={title}
  onFocus={e=>e.target.select()} onChange={e=>setDraft(e.target.value)}
  onBlur={e=>{
    const n=e.target.valueAsNumber
    if(draft!==undefined&&Number.isFinite(n)&&n>=min&&n<=max&&n!==value)onChange(n)
    setDraft(undefined)
  }}
  onKeyDown={e=>{if(e.key==='Enter')e.currentTarget.blur();if(e.key==='Escape')setDraft(undefined)}}/>
}
function Section({title,children,open=false}:{title:string,children:ReactNode,open?:boolean}){
 const [expanded,set]=useState(open)
 return <section className="fold"><button className="sectionTitle" aria-expanded={expanded} onClick={()=>set(!expanded)}>{expanded?<ChevronDown/>:<ChevronRight/>}{title}</button>
 {expanded&&<div>{children}</div>}</section>
}
function Crown({n}:{n:number}){
 const d=n<3?'M3 7 Q10 4 17 7 Q19 10 14 15 Q10 19 6 15 Q1 10 3 7Z':n===3?'M2 10 Q3 6 10 3 Q17 6 18 10 L13 16 Q10 19 7 16Z':n<6?'M3 7 C3 1 15 0 17 7 L16 15 Q10 21 4 15Z':'M2 6 Q3 1 9 3 Q16 0 18 6 L18 14 Q15 19 10 17 Q2 20 2 13Z'
 return <svg viewBox="0 0 20 20" className="crown" fill="none" stroke="currentColor" strokeWidth="1.25" strokeLinejoin="round"><path d={d} fill="currentColor" fillOpacity=".14"/><path d={n<4?'M5 9 Q10 12 15 9':n<6?'M5 8 L10 10 L15 8 M7 13 L10 10 L13 13':'M4 8 L8 10 L13 9 L16 12 M10 5 L11 9 L9 15'}/></svg>
}
interface Props{
 data:Case; plan:Plan; commit:(plan:Plan)=>void; edit:(id:string,patch:Partial<Move>)=>void
 stage:number; selected:string[];select:(ids:string[])=>void
 universal:boolean; setUniversal:(b:boolean)=>void
 table:()=>void; contacts:boolean;setContacts:(b:boolean)=>void; result?:Result
 showPins:boolean;togglePins:()=>void; pair:string;setPair:(key:string)=>void
}
// Keep the entire chart out of fractional stage updates.
const ToothChart=memo(function ToothChart({data,plan,selected,select,universal,setUniversal}:
 Pick<Props,'data'|'plan'|'selected'|'select'|'universal'|'setUniversal'>){
 const label=(code:string)=>numberLabel(code,universal)
 return <section className="chart">
   <div className="row"><strong>Tooth selection</strong><select className="small" aria-label="Numbering" value={universal?'Universal':'FDI'} onChange={()=>setUniversal(!universal)}><option>FDI</option><option>Universal</option></select></div>
   {(['upper','lower'] as const).map(arch=><div className={'dentition '+arch} key={arch}>
    {archOrder(arch).filter(code=>code[1]!=='8'||data.axes[code]).map(code=>
     <button key={code} title={`${label(code)} · ${toothName(code)}`} disabled={!data.axes[code]} aria-pressed={selected.includes(code)}
      onClick={e=>select(e.shiftKey?selected.includes(code)?selected.filter(c=>c!==code):[code,...selected]:[code])}>
       <Crown n={Number(code[1])}/>{label(code).replace('#','')}{plan.moves[code]?.locked&&<i/>}
     </button>)}
   </div>)}
   <div className="row compact"><span>Shift + click to group</span><button onClick={()=>select(Object.keys(data.axes))}>Select all</button></div>
  </section>
})
const icons=[ArrowLeftRight,MoveDiagonal,ArrowUpDown,RotateCw,RotateCcw,Axis3D]
export function Inspector(p:Props){
 const {data,plan,commit,selected,select,universal,contacts}=p
 const id=selected[0],move=plan.moves[id]
 const [tool,setTool]=useState(tools[0])
 const [amount,setAmount]=useState(0)
 const label=(code:string)=>numberLabel(code,universal)
 const unit=data.illustrative?'u':'mm'
 const rows=adjacent(data)
 const totals=iprTotals(plan,data)
 const snap=stageSnapshot(plan,p.stage)
 const [filter,setFilter]=useState<ContactFilter>('all')
 function edit(patch:Partial<Move>){p.edit(id,patch)}
 function setIpr(key:string,amount:number){
  const ipr={...plan.ipr,[key]:amount}
  const iprAt={...(plan.iprAt??{})}
  if(amount>0&&iprAt[key]===undefined)iprAt[key]=0
  if(!(amount>0))delete iprAt[key]
  commit({...plan,ipr,iprAt})
 }
 function setIprAt(key:string,stage:number){
  const at=Math.min(1,Math.max(0,stage/plan.stages))
  commit({...plan,iprAt:{...(plan.iprAt??{}),[key]:at}})
 }
 const ranked=rankContacts(filterContacts(p.result?.contacts??[],filter))
 return <aside className="inspector">
  <div className="tabs">
   <button aria-pressed={!contacts} onClick={()=>p.setContacts(false)}>Movement</button>
   <button aria-pressed={contacts} onClick={()=>p.setContacts(true)}>Contacts & IPR</button>
  </div>
  <div className="scroll">
  {!contacts?<><ToothChart data={data} plan={plan} selected={selected} select={select} universal={universal} setUniversal={p.setUniversal}/>
  {!move?<p className="note">{Object.keys(data.axes).length?'Select a tooth in the viewport or chart.':'No segmented teeth. Assign FDI surfaces during import to enable planning.'}</p>:<>
  <section className="edit" key={id}>
   <div className="row"><span className="toothId">{label(id)}</span><strong>{selected.length>1?`${selected.length} teeth selected`:toothName(id)}</strong>
    <button title="Clear target" disabled={move.locked||selected.length>1} onClick={()=>edit(blankMove())}><Undo2/></button>
    <button className="lock" title={move.locked?'Unlock selection':'Lock selection'} aria-pressed={move.locked} onClick={()=>{
     const moves={...plan.moves}
     for(const code of selected)moves[code]={...moves[code],locked:!move.locked}
     commit({...plan,moves})
    }}>{move.locked?<LockKeyhole/>:<LockKeyholeOpen/>}</button>
   </div>
   {selected.length===1&&<>
   {(['translation','rotation'] as const).map((key,k)=><div className="quantities" key={key}>
    <div className="minor row"><span>{k?'Rotation':'Translation'}</span><span>Final target · {k?'°':unit}</span></div>
    {move[key].map((value,i)=>{
     const n=i+3*k,Icon=icons[n]
     return <label className="quantity" key={i}><Icon/>{labels[n]}
      <Numeric value={value} title={labels[n]} disabled={move.locked} step={k?.5:.05} onChange={v=>{
       const vector=move[key].slice();vector[i]=v;edit({[key]:vector})
      }}/></label>
    })}
   </div>)}
   </>}
  </section>
  {selected.length===1&&<Section title="Sequencing & pivot">
   <div className="row"><span>Start / end (%)</span>
    <Numeric title="Start %" value={move.start*100} step={1} min={0} max={move.end*100-.001} digits={1} disabled={move.locked} onChange={v=>edit({start:v/100})}/>
    <Numeric title="End %" value={move.end*100} step={1} min={move.start*100+.001} max={100} digits={1} disabled={move.locked} onChange={v=>edit({end:v/100})}/>
   </div>
   <p>Pivot offset · world X / Y / Z ({unit})</p>
   <div className="row">{move.pivot.map((v,i)=><Numeric key={i} title={'Pivot '+'XYZ'[i]} value={v} disabled={move.locked} onChange={n=>{const pivot=structuredClone(move.pivot);pivot[i]=n;edit({pivot})}}/>)}</div>
  </Section>}
  <Section title="Group adjustments" key={String(selected.length>1)} open={selected.length>1}>
    <div className="row"><select value={tool.name} onChange={e=>setTool(tools[e.target.selectedIndex])}>{tools.map(t=><option key={t.name}>{t.name}</option>)}</select>
     <Numeric title="Adjustment" value={amount} onChange={setAmount}/>{tool.unit==='mm'?unit:tool.unit}</div>
    <p>{tool.hint} Locked teeth stay unchanged.</p>
   <button className="solid" disabled={!amount} onClick={()=>commit(applyTool(plan,data.axes,selected,tool.name,amount))}>Apply to selection</button>
  </Section></>}
  </>:<>
  <section className="summary">
   <div className="row"><strong>Stage {+p.stage.toFixed(1)}</strong><button aria-pressed={p.showPins} onClick={p.togglePins}>IPR diamonds</button></div>
   <p>Closest surfaces · {unit}. Planned IPR is an annotation in mm, not a prescription.</p>
   <div className="ipr-stats">
    <div><span>Total</span><b>{totals.total.toFixed(2)} mm</b></div>
    <div><span>Upper</span><b>{totals.upper.toFixed(2)}</b></div>
    <div><span>Lower</span><b>{totals.lower.toFixed(2)}</b></div>
    <div><span>Sites</span><b>{totals.count}</b></div>
   </div>
   <p className="stage-cue">{snap.active.length} teeth moving · {snap.iprKeys.length?`IPR due ${snap.iprMm.toFixed(2)} mm`:'no IPR scheduled here'}</p>
   <div className="row wrap">
    <button type="button" className="solid" disabled={!p.result} onClick={()=>commit(suggestIprFromContacts(plan,p.result!.contacts))} title="Seed IPR on intersecting or near adjacent contacts">Suggest from contacts</button>
    <button type="button" disabled={!totals.count} onClick={()=>commit({...plan,ipr:{},iprAt:{}})}>Clear IPR</button>
   </div>
  </section>
  <section className="summary compact-filters">
   <div className="row"><strong>Adjacent pairs</strong>
    <select aria-label="Contact filter" value={filter} onChange={e=>setFilter(e.target.value as ContactFilter)}>
     <option value="all">All contacts</option>
     <option value="intersect">Intersections</option>
     <option value="near">Near (&lt;0.05)</option>
     <option value="open">Open</option>
    </select>
   </div>
  </section>
  <table className="pairs"><thead><tr><th>Pair</th><th>Surface</th><th>IPR · mm</th><th>At</th></tr></thead><tbody>
  {rows.map(({a,b,key})=>{
   const hit=p.result?.contacts.find(c=>c.a===a&&c.b===b)
   if(filter!=='all'){
    if(!hit&&filter!=='open')return null
    if(hit&&filter==='intersect'&&!hit.intersects)return null
    if(hit&&filter==='near'&&(hit.intersects||hit.distance>=.05))return null
    if(hit&&filter==='open'&&(hit.intersects||hit.distance<.05))return null
    if(!hit&&filter==='open'){/* keep */}
    else if(!hit)return null
   }
   const at=plan.iprAt?.[key]??0
   return <tr key={key} id={`pair-${key}`} className={p.pair===key?'chosen':''} onClick={()=>p.setPair(key)}><td>{label(a)}–{label(b)}</td>
    <td className={hit?status(hit):''}>{hit?hit.intersects?'Intersect':hit.distance.toFixed(3):'—'}</td>
    <td onClick={e=>e.stopPropagation()}><Numeric title={`IPR ${key}`} min={0} step={.05} value={plan.ipr[key]??0} onChange={v=>setIpr(key,v)}/></td>
    <td onClick={e=>e.stopPropagation()}><Numeric title={`IPR stage ${key}`} min={0} max={plan.stages} step={1} digits={0} value={Math.round(at*plan.stages)} disabled={!(plan.ipr[key]>0)} onChange={v=>setIprAt(key,v)}/></td></tr>
  })}
  </tbody></table>
  <Section title="Ranked contacts" open>
   {!ranked.length&&<p>No contacts in this filter at the current stage.</p>}
   <ul className="contact-rank">
    {ranked.slice(0,24).map(c=><li key={c.a+':'+c.b} className={status(c)}>
     <button type="button" onClick={()=>p.setPair(`${c.a}:${c.b}`)}>{label(c.a)}–{label(c.b)}</button>
     <span>{c.kind}</span>
     <strong>{c.intersects?'Intersect':c.distance.toFixed(3)}</strong>
    </li>)}
   </ul>
  </Section>
  <section className="summary"><strong>Other intersections</strong>
   {!data.registered&&<p>Interarch checks require a registered bite.</p>}
   {p.result?.contacts.filter(c=>c.kind!=='adjacent'&&c.intersects).map(c=><p key={c.a+':'+c.b}>{label(c.a)} – {label(c.b)} · {c.kind}</p>)}
   <p>Static mesh tests include hidden surfaces. Intersections may include exact contact, and do not measure penetration depth.</p>
  </section>
  </>}
  </div>
  <footer><button onClick={p.table}><Table2/> Movement table</button></footer>
 </aside>
}
