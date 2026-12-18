import {chromium} from 'playwright'
import {createServer} from 'vite'
import {mkdir} from 'node:fs/promises'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import assert from 'node:assert/strict'
const label = process.argv[2] || 'current'
const legacy = label === 'baseline'
const path = resolve('captures',label)
await mkdir(path,{recursive:true})
const browser=await chromium.launch({channel:process.env.CHROME_CHANNEL||'chrome',args:['--enable-unsafe-swiftshader']})
const server=legacy?null:await createServer({server:{host:'127.0.0.1',port:5188}})
try {
 await server?.listen()
 const page=await browser.newPage({viewport:{width:1440,height:900}})
 const errors=[]
 page.on('pageerror',e=>{errors.push(e);console.error(e)})
 page.on('console',m=>{if(m.type()==='error'){errors.push(m.text());console.error(m.text())}})
 await page.goto(legacy?pathToFileURL(resolve('index.html')).href:server.resolvedUrls.local[0])
 if(legacy){
  await page.waitForSelector('canvas',{timeout:12000})
  console.log(await page.evaluate(()=>rows.map(row=>row.map(t=>[t.geometry.attributes.position.count,t.geometry.index.count/3]))))
 }else{
  const click = name => page.getByRole('button',{name,exact:true}).click({timeout:5000})
  await page.getByText('Try sample photos').waitFor()
  await page.evaluate(()=>{
   const gl=WebGL2RenderingContext.prototype
   const draw=gl.drawElements
   gl.drawElements=function(...args){
    if(!window.first) {
     window.first=performance.now()
     window.initialStage=document.querySelector('.stage-tools strong,.stage-summary strong')?.textContent
     requestAnimationFrame(()=>window.presented=performance.now())
    }
    return draw.apply(this,args)
   }
   document.addEventListener('click',()=>window.begin=performance.now(),{once:true,capture:true})
  })
  // Record the browser's frame clock separately. Battery saver and display
  // refresh limits apply to the idle page as well as to WebGL.
  console.log('Idle browser Hz',await page.evaluate(()=>new Promise(resolve=>{
   const samples=[]
   requestAnimationFrame(function frame(t){
    samples.push(t)
    if(samples.length<24)requestAnimationFrame(frame)
    else resolve(Math.round(23000/(t-samples[0])))
   })
  })))
  const measure=async(action,ms=2600)=>{
   await page.evaluate(()=>{
    const proto=WebGL2RenderingContext.prototype
    const draw=proto.drawElements
    let times=[],calls=[],count=0,started=false
    // Ignore hover and analysis updates while Playwright locates the button.
    document.addEventListener('click',()=>{started=true},{capture:true,once:true})
    function frame(t){
     if(count){times.push(t);calls.push(count);count=0}
     raf=requestAnimationFrame(frame)
    }
    let raf=requestAnimationFrame(frame)
    proto.drawElements=function(...args){
     if(started&&this.canvas.classList.contains('model'))count++
     return draw.apply(this,args)
    }
    window.stopSample=()=>{
     proto.drawElements=draw
     cancelAnimationFrame(raf)
     if(times.length<2)throw Error('Expected animated WebGL draws')
     const intervals=times.slice(1).map((t,i)=>t-times[i]).sort((a,b)=>a-b)
     return {
      fps:+(1000*(times.length-1)/(times.at(-1)-times[0])).toFixed(1),
      p95ms:+intervals[Math.ceil(intervals.length*.95)-1].toFixed(1),
      gapsOver25ms:intervals.filter(dt=>dt>25).length,
      medianDrawCalls:calls.sort((a,b)=>a-b)[Math.floor(calls.length/2)]
     }
    }
   })
   await action()
   await page.waitForTimeout(ms)
   return page.evaluate(()=>window.stopSample())
  }
  console.log('Workstation start',await measure(()=>click('Try sample photos')))
  await page.waitForFunction(()=>window.presented)
  console.log('Sample to draw / following frame (ms)',await page.evaluate(()=>[window.first-window.begin,window.presented-window.begin]))
  assert.match(await page.evaluate(()=>window.initialStage),/^Stage 0+ /)
  assert.equal(await page.locator('.track button').count(),4)
  assert.equal(await page.locator('.photo-case-strip,.diamond,.preview-panel,.decision').count(),0)
  assert.equal(await page.locator('.inspector .crown').count(),28)
  assert.equal(await page.getByLabel('Material').inputValue(),'Fast preview')
  await page.screenshot({path:`${path}/Preview.png`})
  await page.getByRole('button',{name:'Replay',exact:true}).waitFor({timeout:8000})
  await page.screenshot({path:`${path}/Finish.png`})
  await click('Start outline')
  await page.screenshot({path:`${path}/Aligned.png`})
  await click('Start outline')
  const playback=await measure(()=>click('Replay'))
  console.log('Workstation replay',playback)
  assert.ok(playback.medianDrawCalls<=35,'Expected batched start outlines')
  await click('Pause')
  const track = page.getByLabel('Treatment stage')
  await track.focus()
  await page.keyboard.press('End')
  assert.equal(await track.inputValue(), await track.getAttribute('max'))
  await page.keyboard.press('ArrowLeft')
  assert.equal(+(await track.inputValue()), +(await track.getAttribute('max'))-1)
  await click('Start')
  await page.screenshot({path:`${path}/Start.png`})
  await click('All stages')
  assert.equal(await page.locator('.track button').count(),21)
  await click('All stages')
  await page.getByLabel('Final',{exact:true}).click()
  await click('Replay this tooth')
  await page.getByText('Full arch').waitFor()
  await click('Full workstation')
  await click('Quick preview')
  await click('Estimated finish')
  const model=await page.locator('.model').boundingBox()
  await page.mouse.click(model.x+model.width*.53,model.y+model.height*.44)
  await page.getByText('Full arch').waitFor({timeout:3000})
  await page.waitForTimeout(1000)
  await page.screenshot({path:`${path}/Single.png`})
  await page.mouse.click(model.x+10,model.y+10)
  assert.equal(await page.getByText('Full arch').count(),0)
  await click('If you continued')
  assert.equal(await page.locator('.decision li').count(),3)
  await page.screenshot({path:`${path}/Decision.png`})
  await click('Photos')
  await page.waitForFunction(()=>[...document.querySelectorAll('.photo-case-strip img')].filter(i=>i.naturalWidth).length===5)
  await click('Photos')
  await click('IPR')
  await page.waitForFunction(()=>document.querySelector('.preview-panel [role=status]')?.textContent.includes('example sites'))
  await click('IPR')
  await click('Estimated finish')
  await page.setViewportSize({width:390,height:844})
  await page.waitForTimeout(300)
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),390)
  await page.screenshot({path:`${path}/Mobile.png`})
  await click('Lower occlusal')
  await page.waitForTimeout(300)
  await page.screenshot({path:`${path}/MobileLower.png`})
  await click('Full workstation')
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),390)
  await page.screenshot({path:`${path}/MobileEditor.png`,fullPage:true})
  await click('Quick preview')
  await click('New photo case')
  await click('Upload photos')
  for(const file of ['center.jpg','top.jpg','bottom.jpg','left.webp','right.jpg']){
   if(file==='right.jpg')await page.evaluate(()=>{
    window.first=window.presented=0
    document.addEventListener('change',()=>window.begin=performance.now(),{once:true,capture:true})
   })
   await page.locator('input[type=file]').setInputFiles(resolve('public/demo-photos',file))
   if(file!=='right.jpg')await click('Next')
  }
  await page.waitForFunction(()=>window.presented)
  console.log('Fifth upload to draw / following frame (ms)',await page.evaluate(()=>[window.first-window.begin,window.presented-window.begin]))
  await click('Photos')
  await page.waitForFunction(()=>[...document.querySelectorAll('.photo-case-strip img')].filter(i=>i.naturalWidth).length===5)
  await click('Front smile')
  await page.locator('.reference-photo').waitFor()
  await click('Photos')
  await click('Findings')
  await page.screenshot({path:`${path}/Findings.png`})
  await click('Findings')
  await click('Upper occlusal')
  await page.waitForTimeout(380)
  await page.screenshot({path:`${path}/PreviewUpper.png`})
  await page.setViewportSize({width:1440,height:900})
  await click('Full workstation')
  await page.waitForSelector('.inspector')
  await click('Right')
  const field=page.getByLabel('Mesial / distal')
  const before=await field.inputValue()
  await field.fill('0.75')
  await field.press('Enter')
  await click('Quick preview')
  assert.equal(await page.getByRole('button',{name:'Right',exact:true}).getAttribute('aria-pressed'),'true')
  assert.equal(await page.getByLabel('Treatment stage').inputValue(),'20')
  await click('Stage 7')
  await click('Full workstation')
  assert.equal(await page.getByLabel('Treatment stage').inputValue(),'7')
  assert.equal(await field.inputValue(),'0.75')
  await click('Undo')
  assert.equal(await field.inputValue(),before)
  await click('Redo')
  assert.equal(await field.inputValue(),'0.75')
  await click('Undo')
  await click('Posterior')
  await click('Lower arch')
  await click('Quick preview')
  assert.equal(await page.getByRole('button',{name:'Posterior',exact:true}).getAttribute('aria-pressed'),'true')
  await click('Full workstation')
  assert.equal(await page.getByRole('button',{name:'Lower arch',exact:true}).getAttribute('aria-pressed'),'false')
  await click('Front')
  await click('Split view')
  await click('Start')
  console.log('Split playback',await measure(()=>click('Play')))
  await page.getByLabel('Final',{exact:true}).click()
  await page.screenshot({path:`${path}/Fast split.png`})
  await click('Split view')
  await page.getByLabel('Surface analysis').selectOption('Displacement')
  await click('Start')
  const displacement=await measure(()=>click('Play'),1800)
  console.log('Displacement playback',displacement)
  assert.equal(displacement.medianDrawCalls,playback.medianDrawCalls)
  await click('Estimated finish')
  await page.screenshot({path:`${path}/Displacement.png`})
  await page.getByLabel('Surface analysis').selectOption('None')
  await click('Attachment')
  const arch=await page.locator('.model').boundingBox()
  await page.mouse.click(arch.x+arch.width*.54,arch.y+arch.height*.45)
  await page.screenshot({path:`${path}/Attachment.png`})
  await click('Undo')
  await click('Select')
  await click('Rotate')
  await page.screenshot({path:`${path}/Rotation.png`})
  await click('Select')
  await click('IPR')
  await page.waitForSelector('.diamond')
  const ipr=page.getByLabel('IPR 11:21',{exact:true})
  await ipr.fill('0.15')
  await ipr.press('Enter')
  await page.getByLabel('IPR stage 11:21',{exact:true}).fill('5')
  await page.getByLabel('IPR stage 11:21',{exact:true}).press('Enter')
  await click('Quick preview')
  await click('IPR')
  await page.waitForSelector('.diamond')
  assert.equal(await page.locator('.diamond').count(),1)
  await click('Full workstation')
  assert.equal(await ipr.inputValue(),'0.15')
  assert.equal(await page.getByLabel('IPR stage 11:21',{exact:true}).inputValue(),'5')
  await click('IPR')
  await click('Movement')
  await page.getByLabel('Material').selectOption('Photorealistic')
  await page.waitForTimeout(800)
 }
 for(const [view,action] of [['Front','show(2);yaw=0;pitch=0;draw()'],['Right','yaw=1.15;draw()'],['Lower occlusal','show(0);topview.click()'],['Upper occlusal','show(1);topview.click()']]){
  if(legacy)await page.evaluate(action)
  else await page.getByRole('button',{name:view,exact:true}).click({timeout:4000})
  await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>requestAnimationFrame(()=>r())))))
  if(!legacy)await page.waitForTimeout(350)
  await page.screenshot({path:`${path}/${view}.png`})
 }
 if(!legacy){
  console.log('crown icon',await page.locator('.dentition .crown').first().boundingBox())
  await page.getByRole('button',{name:'Front',exact:true}).click()
  await page.getByRole('button',{name:'Final',exact:true}).first().click()
  await page.getByRole('button',{name:'IPR',exact:true}).click()
  await page.getByRole('button',{name:'Contact markers'}).click()
  await page.waitForFunction(()=>!/Analyzing/.test(document.querySelector('.statusbar')?.textContent??''))
  await page.waitForTimeout(300)
  await page.screenshot({path:`${path}/Final IPR.png`})
  console.log(await page.locator('.statusbar').textContent(), await page.locator('.diamond').count())
  await page.getByRole('button',{name:'IPR',exact:true}).click()
  await page.getByRole('button',{name:'Contact markers'}).click()
  await page.getByLabel('Material').selectOption('Clinical CAD')
  await page.getByLabel('Surface analysis').selectOption('Occlusion')
  await page.getByRole('button',{name:'Split view'}).click()
  await page.waitForTimeout(1500)
  await page.screenshot({path:`${path}/Split occlusion.png`})
  await page.getByLabel('Surface analysis').selectOption('None')
  await page.getByRole('button',{name:'Split view'}).click()
  await page.getByRole('button',{name:'Translate'}).click()
  await page.waitForTimeout(300)
  await page.screenshot({path:`${path}/Translate.png`})
  await page.getByRole('button',{name:'Movement table'}).click()
  await page.screenshot({path:`${path}/Table.png`})
  await page.keyboard.press('Escape')
  await page.getByRole('button',{name:'Import scans'}).click()
  await page.waitForTimeout(500)
  await page.screenshot({path:`${path}/Import.png`})
 }
 assert.deepEqual(errors,[])
}finally{await browser.close();await server?.close()}
