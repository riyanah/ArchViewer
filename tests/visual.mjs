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
  await page.getByRole('button',{name:'Use sample photos'}).click({timeout:8000})
  await page.waitForTimeout(800)
  await page.screenshot({path:`${path}/Intake.png`})
  await page.getByRole('button',{name:'Continue to planning'}).click()
  await page.waitForTimeout(900)
  await page.screenshot({path:`${path}/Planning.png`})
  await page.waitForSelector('canvas.model',{timeout:15000})
  await page.waitForTimeout(600)
 }
 for(const [view,action] of [['Front','show(2);yaw=0;pitch=0;draw()'],['Right','yaw=1.15;draw()'],['Lower occlusal','show(0);topview.click()'],['Upper occlusal','show(1);topview.click()']]){
  if(legacy)await page.evaluate(action)
  else await page.getByRole('button',{name:view,exact:true}).click({timeout:4000})
  await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>requestAnimationFrame(()=>r())))))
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
