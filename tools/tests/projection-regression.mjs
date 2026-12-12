import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {gunzipSync} from 'node:zlib';
import {loadSubstratePack} from '@xananode/core';
import { spawnSync } from 'node:child_process';
import { searchViewerNodes, startViewerPlaybackSessionForNode, pickNextViewerTrailNode } from '../../assets/js/viewer-engine.js';
const nodes = [{id:'high',title:'A known fact',importance:100,summary:'A useful record'}];
assert.equal(searchViewerNodes(nodes,'zzqvnonexistent73492').results.length,0);
assert.equal(searchViewerNodes(nodes,'known fact').results.length,1);
const steps=Array.from({length:14},(_,i)=>({id:`step-${i}`,title:`Step ${i}`,type:'concept'}));
const trail={id:'trail',type:'trail',trail_nodes:steps.map(n=>n.id)};
let active=startViewerPlaybackSessionForNode(trail,[trail,...steps],{nodeIds:new Set([trail,...steps].map(n=>n.id)),playback:true})?.activeTrail;
assert.ok(active); let focus='trail';
for(const step of steps){const choice=pickNextViewerTrailNode(active,focus);assert.equal(choice.nextId,step.id);active=choice.trail;focus=choice.nextId;}
const root=fs.mkdtempSync(path.resolve('tmp-audit-fixture-'));fs.mkdirSync(path.join(root,'content'),{recursive:true});fs.mkdirSync(path.join(root,'imports','fixture','nodes'),{recursive:true});
fs.mkdirSync(path.join(root,'imports','fixture','assets'),{recursive:true});
fs.writeFileSync(path.join(root,'hugo.yaml'),'baseURL: "https://audit.example/"\ntitle: Audit\ntheme: "xananode-hugo"\noutputs:\n  home: [HTML, JSON]\nparams:\n  xananode:\n    namespace: "audit.example"\n    authoring_mode: "markdown-authoring"\n    downloadSubstrate:\n      enabled: true\n');
const base=JSON.parse(fs.readFileSync('exampleSite/static/substrate-bundle.json')).nodes.find(n=>n.type==='source');
for(const [name,ns,priv] of [['one','alpha',false],['two','beta',false],['secret','private',true]]){
 const node={...base,id:`audit.${ns}:source/same-tail`,title:priv?'PRIVATE_SENTINEL_9721':name,body:priv?'PRIVATE_SENTINEL_9721':'PUBLIC_BODY_SENTINEL_7139',content:priv?'PRIVATE_SENTINEL_9721':'Public source',relationships:[],sharing:{shareable:!priv,scope:priv?'private':'public'}};
 delete node.imported_from;delete node.pack_id;delete node.pack_mode;
 const dir=path.join(root,'imports',ns==='beta'?'other':'fixture','nodes');fs.mkdirSync(dir,{recursive:true});fs.writeFileSync(path.join(dir,`${name}.json`),JSON.stringify(node));
}
fs.writeFileSync(path.join(root,'imports','fixture','relationships.json'),JSON.stringify({relationships:[{id:'audit.alpha:relationship/cross-pack',type:'related_to',summary:'Fixture relationship',source:'audit.alpha:source/same-tail',target:'audit.beta:source/same-tail'},{id:'audit.alpha:relationship/private',type:'related_to',summary:'Fixture relationship',source:'audit.alpha:source/same-tail',target:'audit.private:source/same-tail'}]}));
fs.copyFileSync('tools/tests/fixtures/private.epub',path.join(root,'imports','fixture','assets','private.epub'));
const result=spawnSync(process.execPath,['tools/prepare-xananode.mjs',root],{encoding:'utf8',env:{...process.env,XANANODE_SDK_ROOT:path.resolve('../XanaNode-Core-SDK')}});
assert.equal(result.status,0,result.stdout+result.stderr);
const feed=JSON.parse(fs.readFileSync(path.join(root,'static','xananode-viewer.json')));
assert.ok(feed.nodes.find(n=>n.protocol_id==='audit.alpha:source/same-tail').html.includes('PUBLIC_BODY_SENTINEL_7139'),'Canonical body survives imported projection');
assert.equal(feed.nodes.filter(n=>n.title==='PRIVATE_SENTINEL_9721').length,0);
assert.ok(feed.edges.some(e=>e.source==='audit.alpha:source/same-tail'&&e.target==='audit.beta:source/same-tail'),'public cross-pack link must survive');
assert.ok(!feed.edges.some(e=>e.target.includes('audit.private:')));
assert.equal(new Set(feed.nodes.map(n=>n.url)).size,feed.nodes.length);
for(const n of feed.nodes) assert.ok(fs.existsSync(path.join(root,'static',n.url,'index.html')),n.url);
function scan(dir){for(const entry of fs.readdirSync(dir,{withFileTypes:true})){const p=path.join(dir,entry.name);if(entry.isDirectory())scan(p);else assert.ok(!fs.readFileSync(p).includes(Buffer.from('PRIVATE_SENTINEL_9721')),p);}}
scan(path.join(root,'static'));
const archive=path.join(root,'static','archives',fs.readdirSync(path.join(root,'static','archives')).find(name=>name.endsWith('.substrate')));
const archiveData=JSON.parse(gunzipSync(fs.readFileSync(archive)));
for(const file of archiveData.files){assert.ok(!file.path.includes('private.epub'));assert.ok(!Buffer.from(file.content,'base64').includes(Buffer.from('PRIVATE_SENTINEL_9721')),file.path);} 
const reopened=loadSubstratePack(archive);assert.deepEqual(reopened.errors,[]);assert.equal(reopened.nodes.length,feed.nodes.length);
const index=JSON.parse(fs.readFileSync(path.join(root,'static','nodes-index.json')));
assert.equal(new Set(index.nodes.map(n=>n.path)).size,index.nodes.length);
if (process.env.XANANODE_HUGO) {
 const built=spawnSync(process.env.XANANODE_HUGO,['--source',root,'--themesDir','../..'],{encoding:'utf8'});assert.equal(built.status,0,built.stdout+built.stderr);scan(path.join(root,'public'));
}
console.log('PASS: nonsense search, 14-step traversal, duplicate-tail routes, private source and asset exclusion, unique node files.');

