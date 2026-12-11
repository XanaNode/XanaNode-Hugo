import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
const root=path.resolve(process.argv[2]);
const home=fs.readFileSync(path.join(root,'index.html'),'utf8');
const bundle=home.match(/<script[^>]*src="(\/js\/xananode\.[a-f0-9]+\.js)"/i)?.[1];
if(!bundle || !fs.existsSync(path.join(root,bundle))) throw new Error('Missing fingerprinted viewer bundle');
const versions=new Map(['style.min.css','viewer.min.css'].map(name=>{const p=path.join(root,'css',name);return [name,crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex').slice(0,16)];}));
let changed=0;
function visit(dir){for(const e of fs.readdirSync(dir,{withFileTypes:true})){const p=path.join(dir,e.name);if(e.isDirectory())visit(p);else if(e.name.endsWith('.html')){const before=fs.readFileSync(p,'utf8');let after=before.replaceAll('src="/js/xananode.js"',`src="${bundle}"`);for(const [name,version] of versions)after=after.replaceAll(`href="/css/${name}"`,`href="/css/${name}?v=${version}"`);if(after!==before){fs.writeFileSync(p,after);changed++;}}}}
visit(root);console.log(`Versioned viewer assets in ${changed} pages; shared bundle ${bundle}`);
