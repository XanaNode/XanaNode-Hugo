import assert from 'node:assert/strict';
const {chromium}=await import(process.env.XANANODE_PLAYWRIGHT_MODULE || 'playwright');
const b=await chromium.launch({channel:process.env.XANANODE_BROWSER_CHANNEL || 'msedge',headless:true});const p=await b.newPage({viewport:{width:1400,height:916}});const errors=[];p.on('pageerror',e=>{errors.push(e.message);console.log(e.stack);});
try{
 await p.addInitScript(()=>localStorage.setItem('xananode.interfaceTourCompleted','true'));
 await p.goto(new URL(process.env.XANANODE_TEST_PAGE || '/concept/xananode/', process.env.XANANODE_TEST_URL || 'http://127.0.0.1:8765').href);await p.locator('.graph-node.selected').waitFor();
 const old=await p.locator('.graph-node[data-node-id]').evaluateAll(es=>es.map(e=>e.dataset.nodeId));
 const next=await p.locator('.graph-node:not(.selected)[data-node-id]').first().getAttribute('data-node-id');
 await p.locator('.graph-node:not(.selected)[data-node-id]').first().dispatchEvent('click');
 assert.equal(await p.locator('#xana-stage').getAttribute('data-transitioning'),'true');
 const active=await p.locator('.graph-node[data-node-id]').evaluateAll(es=>es.map(e=>e.dataset.nodeId));
 assert.ok(active.includes(next));
 const leaving=old.filter(id=>!active.includes(id));
 if(leaving.length) assert.equal(await p.locator('.graph-departing .graph-node').count(),leaving.length);
 const common=active.find(id=>old.includes(id)&&id!==next);
 const position=()=>p.locator('[data-node-id]').evaluateAll((es,id)=>es.find(e=>e.dataset.nodeId===id)?.getAttribute('transform'),common);
 const during=await position();await p.waitForFunction(()=>!document.querySelector('#xana-stage').hasAttribute('data-transitioning'));const after=await position();assert.notEqual(during,after);
 assert.equal(await p.locator('.graph-departing').count(),0);assert.equal(new Set(active).size,active.length);
 // Rapid navigation finishes the previous transition before starting another.
 await p.locator('.graph-node:not(.selected)[data-node-id]').first().dispatchEvent('click');
 await p.locator('.graph-node:not(.selected)[data-node-id]').last().dispatchEvent('click');
 await p.waitForFunction(()=>!document.querySelector('#xana-stage').hasAttribute('data-transitioning'));
 assert.equal(await p.locator('.graph-departing').count(),0);
 await p.emulateMedia({reducedMotion:'reduce'});
 await p.locator('.graph-node:not(.selected)[data-node-id]').first().dispatchEvent('click');
 assert.equal(await p.locator('#xana-stage').getAttribute('data-transitioning'),null);
 assert.deepEqual(errors,[]);console.log('PASS shared-node movement, departure cleanup, rapid navigation, reduced motion');
}finally{await b.close();}

