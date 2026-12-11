import assert from 'node:assert/strict';import fs from 'node:fs';import path from 'node:path';import http from 'node:http';
const {chromium}=await import(process.env.XANANODE_PLAYWRIGHT_MODULE || 'playwright');
const root=path.resolve('tmp-audit-public');const types={'.html':'text/html','.js':'text/javascript','.json':'application/json','.css':'text/css','.svg':'image/svg+xml'};
const server=http.createServer((req,res)=>{let p=path.join(root,decodeURIComponent(new URL(req.url,'http://local').pathname));if(!p.startsWith(root)){res.writeHead(403);return res.end();}try{if(fs.statSync(p).isDirectory())p=path.join(p,'index.html');res.setHeader('Content-Type',types[path.extname(p)]||'application/octet-stream');res.end(fs.readFileSync(p));}catch{res.writeHead(404);res.end();}});await new Promise(r=>server.listen(0,'127.0.0.1',r));const base=`http://127.0.0.1:${server.address().port}`;
const browser=await chromium.launch({channel:process.env.XANANODE_BROWSER_CHANNEL || 'msedge',headless:true});const page=await browser.newPage({viewport:{width:1440,height:1000}});const errors=[];page.on('pageerror',e=>errors.push(e.message));
try{
 await page.addInitScript(()=>{localStorage.setItem('xananode.interfaceTourCompleted','true');localStorage.setItem('xananode.ttsNarrator','false');});
 const feed=JSON.parse(fs.readFileSync(path.join(root,'xananode-viewer.json')));const trail=feed.nodes.find(n=>n.id==='protocol-artifacts-trail');const first=feed.nodes.find(n=>n.id===trail.trail_nodes[0]);
 await page.goto(`${base}${first.url}?trail=${trail.id}`);await page.locator('[data-trail-player-next]').waitFor({timeout:30000});
 const count=await page.locator('[data-trail-player-jump]').count();assert.ok(count>=13,`Only ${count} trail steps`);
 for(let i=1;i<count;i++){await page.locator('[data-trail-player-next]').click();await page.waitForTimeout(1600);assert.ok(new URL(page.url()).searchParams.get('trail'));assert.equal(await page.locator('[data-trail-player-jump]').count(),count);}
 const shared=page.url();await page.reload();await page.locator('[data-trail-player-next]').waitFor();assert.equal(await page.locator('[data-trail-player-jump]').count(),count);assert.equal(page.url(),shared);
 await page.screenshot({path:'tmp-audit-trail.png',fullPage:true});
 // A branch at the last ordinary step must still offer Next, including on mobile.
 const branching=feed.nodes.find(n=>n.id==='branching-orientation-trail');
 const branchAfter=feed.nodes.find(n=>n.id==='xananode');
 await page.setViewportSize({width:390,height:844});
 for(const [choice,expected] of [[0,7],[1,5]]) {
  await page.goto(`${base}${branchAfter.url}?trail=${branching.id}`);
  await page.locator('[data-trail-player-next]').waitFor();
  await page.locator('[data-trail-player-next]').click();
  await page.locator(`[data-trail-choice="${choice}"]`).click();await page.waitForTimeout(1800);
  assert.equal(await page.locator('[data-trail-player-jump]').count(),expected);
  await page.reload();await page.locator('[data-trail-player-next]').waitFor();
  assert.equal(await page.locator('[data-trail-player-jump]').count(),expected);
 }
 await page.setViewportSize({width:1440,height:1000});
 await page.goto(`${base}/concept/tumbler-addressing/`);
 await page.locator('.xana-transclusion-details summary').first().click();
 assert.ok((await page.locator('.xana-transclusion-details').first().innerText()).includes('sha256:'));
 await page.locator('.xana-transclusion-source').first().click();
 await page.locator('.xana-fragment-note').waitFor();
 assert.ok(page.url().includes('#fragment/0004'));
 assert.deepEqual(errors,[]);console.log(JSON.stringify({pass:true,steps:count,reload:true,mobileBranchReload:true,fragmentNavigation:true,errors}));
}catch(error){console.log(JSON.stringify({errors,url:page.url(),body:(await page.locator("body").innerText()).slice(0,2000)}));await page.screenshot({path:"tmp-browser-failure.png"});throw error;}finally{await browser.close();await new Promise(r=>server.close(r));}
