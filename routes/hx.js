const r=require('express').Router(),{getDb}=require('../db'),E=process.env;
const q=(s,...a)=>getDb().prepare(s).run(...a),all=(s,...a)=>getDb().prepare(s).all(...a),one=(s,...a)=>getDb().prepare(s).get(...a);
const A='/'+(E.ADMIN_PATH||'admin').replace(/[^\w-]/g,'');
const crypto=require('crypto'),KEY=crypto.scryptSync(E.CRED_KEY||E.SESSION_SECRET,'hx-credentials',32);
// AES-256-GCM: payment settings are never stored as plain text
const enc=v=>{const iv=crypto.randomBytes(12),c=crypto.createCipheriv('aes-256-gcm',KEY,iv),d=Buffer.concat([c.update(v,'utf8'),c.final()]);return'v1:'+Buffer.concat([iv,c.getAuthTag(),d]).toString('base64');};
const dec=v=>{if(!v.startsWith('v1:'))return v;try{const b=Buffer.from(v.slice(3),'base64'),c=crypto.createDecipheriv('aes-256-gcm',KEY,b.subarray(0,12));c.setAuthTag(b.subarray(12,28));return Buffer.concat([c.update(b.subarray(28)),c.final()]).toString('utf8');}catch{return'';}};
const set=k=>dec(one('SELECT v FROM hx_set WHERE k=?',k)?.v||'');
const put=(k,v)=>{q('DELETE FROM hx_set WHERE k=?',k);q('INSERT INTO hx_set VALUES(?,?)',k,enc(v));};
const adm=(req,res,n)=>req.session?.admin?n():res.redirect(A+'/login');
const codeFor=id=>require('crypto').createHmac('sha256',E.PAIRING_CODE).update('server:'+id).digest('hex').slice(0,32);
const plug=(req,res,n)=>{req.gm=all('SELECT id,name FROM servers').find(s=>codeFor(s.id)===req.get('X-Pair-Code'));req.gm?n():res.sendStatus(401);};
const esc=t=>String(t??'').replace(/[&<>"]/g,c=>'&#'+c.charCodeAt(0)+';');
const live=new Map(); // one entry per connected Minecraft server
function start(){for(const t of ['set(k TEXT UNIQUE,v TEXT)','done(pid TEXT UNIQUE)','sent(pid TEXT,server TEXT,UNIQUE(pid,server))','img(id TEXT UNIQUE,data TEXT)','pay(pid TEXT UNIQUE,utr TEXT UNIQUE,method TEXT,proof TEXT)'])q('CREATE TABLE IF NOT EXISTS hx_'+t);
 let busy=false;setInterval(async()=>{if(busy)return;busy=true;try{await fampay()}catch(e){console.error('FamPay:',e.message)}busy=false},45000);}
function approve(pid){const o=one("SELECT * FROM purchases WHERE purchase_id=? AND status='pending'",pid);if(!o)return;
 q("UPDATE purchases SET status='completed' WHERE purchase_id=?",pid);
 if(one('SELECT 1 AS x FROM top_buyers WHERE mc_username=?',o.mc_username))q('UPDATE top_buyers SET total_spent=total_spent+? WHERE mc_username=?',o.amount,o.mc_username);
 else q('INSERT INTO top_buyers (mc_username,mc_uuid,total_spent,slot_order) VALUES (?,?,?,?)',o.mc_username,o.mc_uuid,o.amount,(one('SELECT MAX(slot_order) AS m FROM top_buyers')?.m||0)+1);}
// these two marked orders paid without any proof
r.all(['/api/payment/verify','/api/payment/callback'],(req,res)=>res.sendStatus(410));
r.get('/api/admin/heartbeat',(req,res)=>{const on=[...live.values()].filter(x=>Date.now()-x.seen<90000);
 res.json({success:true,online:on.length>0,players:on.reduce((n,x)=>n+x.players,0),tps:on.length?Math.min(...on.map(x=>x.tps)):0});});
// the pairing code decides the gamemode; a different server name in the config is rejected
const gamemode=req=>{const name=String(req.query.server||'').trim();return(!name||name.toLowerCase()===req.gm.name.toLowerCase())&&{id:req.gm.id,key:String(req.gm.id)};};
r.get('/api/plugin/queue',plug,(req,res)=>{const g=gamemode(req);if(!g)return res.status(404).send('Unknown server name');
 live.set(g.key,{seen:Date.now(),players:+req.get('X-Players')||0,tps:+req.get('X-TPS')||0});
 const first=one('SELECT MIN(id) AS id FROM servers')?.id;
 res.json(all("SELECT * FROM purchases WHERE status='completed' AND purchase_id NOT IN (SELECT pid FROM hx_done) AND purchase_id NOT IN (SELECT pid FROM hx_sent WHERE server=?)",g.key).filter(o=>/^\.?\w{1,16}$/.test(o.mc_username)).map(o=>{const commands=[];
  for(const i of JSON.parse(o.items||'[]')){const perk=one('SELECT p.commands,c.server_id FROM perks p LEFT JOIN categories c ON c.id=p.category_id WHERE p.id=?',i.perk_id);
   if(!perk||(g.id&&(perk.server_id||first)!==g.id))continue;let list;try{list=JSON.parse(perk.commands||'[]')}catch{list=perk.commands}
   if(!Array.isArray(list))list=String(list).split('\n');
   for(let n=0;n<Math.min(+i.quantity||1,64);n++)for(const c of list){const t=String(c.command||c).trim().replace(/^\//,'').replace(/\{(player|username)\}|%player%/g,o.mc_username);if(t)commands.push(t);}}
  return{id:o.purchase_id,commands};}).filter(o=>o.commands.length));});
r.post('/api/plugin/done',plug,(req,res)=>{const g=gamemode(req);if(!g)return res.sendStatus(404);
 if(g.key)q('INSERT OR IGNORE INTO hx_sent VALUES(?,?)',String(req.query.id),g.key);else q('INSERT OR IGNORE INTO hx_done VALUES(?)',String(req.query.id));res.sendStatus(200);});
const page=b=>{const a=require('fs').readFileSync(require('path').join(__dirname,'../admin/index.html'),'utf8');
 const head=(a.match(/<link[^>]+stylesheet[^>]*>|<style>[\s\S]*?<\/style>/g)||[]).join('');
 return'<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'+head+'<style>body{display:block;padding:12px;overflow:auto;max-width:640px}.c{background:rgba(255,255,255,.03);border:1px solid rgba(255,255,255,.09);border-radius:12px;padding:16px;margin:12px 0}img{max-width:220px;display:block}</style><body>'+b.replace(/<(input(?![^>]*checkbox)|select|textarea)/g,'<$1 class="form-input"').replace(/<button/g,'<button class="btn btn-primary"');};
const script=`<script>const post=(u,b)=>fetch(u,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(b)});const read=(f,cb)=>{if(!f)return;const r=new FileReader();r.onload=()=>cb(r.result);r.readAsDataURL(f)};</script>`;
r.get('/pay',(req,res)=>{const o=one("SELECT * FROM purchases WHERE purchase_id=? AND status='pending'",String(req.query.id||''));if(!o)return res.send(page('<h2>Order not found</h2>'));
 const m=[['fampay','FamPay (auto verify)'],['manual','QR + screenshot (staff verify)']].filter(x=>set(x[0])==='1');
 res.send(page(!m.length?'<h2>Payments are currently disabled</h2>':`<h2>Pay ₹${esc(o.amount)}</h2><div class="c">UPI ID: <b>${esc(set('upi'))}</b>${set('qr')?`<img src="${esc(set('qr'))}">`:''}</div><div class="c"><select id="m">${m.map(x=>`<option value="${x[0]}">${x[1]}</option>`).join('')}</select><input id="u" placeholder="UTR / Transaction ID">Payment screenshot (QR method)<input type="file" id="f" accept="image/*"><button id="b">Submit</button></div>${script}<script>let proof='';f.onchange=()=>read(f.files[0],x=>proof=x);b.onclick=async()=>{const r=await post('/pay',{id:${JSON.stringify(o.purchase_id)},utr:u.value.trim(),method:m.value,proof});if(r.ok)document.body.innerHTML='<h2>Submitted. Your rank will be delivered after verification.</h2>';else alert(await r.text())}</script>`));});
r.post('/pay',(req,res)=>{const{id,utr,method,proof}=req.body;
 if(!/^\w{10,30}$/.test(utr)||!['fampay','manual'].includes(method)||set(method)!=='1')return res.status(400).send('Check the UTR / Transaction ID');
 if(method==='manual'&&!/^data:image\/(png|jpe?g|webp);base64,[\w+/=]+$/.test(proof))return res.status(400).send('Attach the payment screenshot');
 if(!one("SELECT 1 AS x FROM purchases WHERE purchase_id=? AND status='pending'",id)||one('SELECT 1 AS x FROM hx_pay WHERE pid=? OR utr=?',id,utr))return res.status(400).send('This order or UTR has already been used');
 q('INSERT INTO hx_pay VALUES(?,?,?,?)',id,utr,method,method==='manual'?proof:'');res.send('ok');});
r.get(A+'/payments',adm,(req,res)=>{const box=(k,l)=>`<label><input type="checkbox" id="${k}" ${set(k)==='1'?'checked':''}> ${l}</label><br>`,inp=(k,l,v=set(k))=>`${l}<input id="${k}" value="${esc(v)}">`;
 res.send(page(`<h2>Payments</h2><div class="c">${inp('upi','UPI ID')}QR image<input type="file" id="qrf" accept="image/*">${set('qr')?`<img src="${esc(set('qr'))}">`:''}${box('manual','Manual QR on')}${box('fampay','FamPay auto on')}${inp('email','FamPay Gmail')}${inp('pass','Gmail App Password',set('pass')?'********':'')}${inp('sender','FamPay sender domain',set('sender')||'famapp.in')}<button id="s">Save</button></div><h3>Pending</h3>${all("SELECT h.*,p.amount,p.mc_username FROM hx_pay h JOIN purchases p ON p.purchase_id=h.pid WHERE p.status='pending'").map(o=>`<div class="c">${esc(o.mc_username)} ₹${esc(o.amount)} (${o.method})<br>UTR ${esc(o.utr)}${o.proof?`<img src="${o.proof}">`:''}<button data-id="${esc(o.pid)}" data-ok="1">Approve</button><button data-id="${esc(o.pid)}" data-ok="">Reject</button></div>`).join('')||'No pending orders'}${script}<script>let qr;qrf.onchange=()=>read(qrf.files[0],x=>qr=x);s.onclick=async()=>{const b={qr};for(const k of ['upi','email','pass','sender'])b[k]=document.getElementById(k).value.trim();for(const k of ['manual','fampay'])b[k]=document.getElementById(k).checked?'1':'';alert((await post(location.pathname,b)).ok?'Saved':'Failed')};document.querySelectorAll('[data-id]').forEach(e=>e.onclick=async()=>{if(confirm(e.textContent+'?')){await post(location.pathname+'/order',e.dataset);location.reload()}})</script>`));});
r.post(A+'/payments',adm,(req,res)=>{for(const k of ['upi','qr','manual','fampay','email','pass','sender']){const v=req.body[k];if(typeof v!=='string'||(k==='pass'&&v==='********'))continue;put(k,v);}res.send('ok');});
r.post(A+'/payments/order',adm,(req,res)=>{const{id,ok}=req.body;if(ok)approve(id);else q("UPDATE purchases SET status='rejected' WHERE purchase_id=? AND status='pending'",id);res.send('ok');});
async function fampay(){if(set('fampay')!=='1')return;const wait=all("SELECT h.pid,h.utr,p.amount FROM hx_pay h JOIN purchases p ON p.purchase_id=h.pid WHERE h.method='fampay' AND p.status='pending'");if(!wait.length)return;
 const from=set('sender')||'famapp.in',{ImapFlow}=require('imapflow'),c=new ImapFlow({host:'imap.gmail.com',port:993,secure:true,logger:false,auth:{user:set('email'),pass:set('pass')}});c.on('error',()=>{});await c.connect();const lock=await c.getMailboxLock('INBOX');
 try{for(const o of wait){const ids=await c.search({from,body:o.utr,since:new Date(Date.now()-2*864e5)});if(!ids||!ids.length)continue;
  for await(const m of c.fetch(ids,{source:true})){const raw=m.source.toString().replace(/=\r?\n/g,''),auth=raw.split(/\r?\n\r?\n/)[0].match(/^Authentication-Results: mx\.google\.com;[\s\S]*?(?=\r?\n\S)/m)?.[0]||'',amt=raw.match(/(?:₹|=E2=82=B9|Rs\.?|INR)\s*([\d,]+(?:\.\d+)?)/);
   if(/dmarc=pass/.test(auth)&&auth.includes(from)&&/received/i.test(raw)&&amt&&+amt[1].replace(/,/g,'')===+o.amount)approve(o.pid);}}
 }finally{lock.release();await c.logout();}}
r.post(A+'/image',adm,(req,res)=>{const d=String(req.body.data);if(!/^data:image\/(png|jpeg|webp);base64,[\w+/=]+$/.test(d))return res.sendStatus(400);const id=crypto.randomBytes(8).toString('hex');q('INSERT INTO hx_img VALUES(?,?)',id,d);res.json({url:'/img/'+id});});
r.get('/img/:id',(req,res)=>{const x=one('SELECT data FROM hx_img WHERE id=?',req.params.id);if(!x)return res.sendStatus(404);const[h,b]=x.data.split(',');res.type(h.slice(5,h.indexOf(';'))).send(Buffer.from(b,'base64'));});
const links=t=>String(t||'').split('\n').map(l=>{const[name,link]=l.split('|').map(x=>(x||'').trim());return{name,link};}).filter(v=>v.name&&/^https?:\/\//.test(v.link));
const pages=()=>{try{const p=JSON.parse(set('pages'));if(Array.isArray(p))return p;}catch{}
 return[{id:'vote',title:'Vote',text:'',links:set('votes')},{id:'staff',title:'Staff',text:'',links:''},...set('sections').split(/^#/m).slice(1).map((b,i)=>{const[t,...l]=b.split('\n');return{id:'p'+i,title:t.trim(),text:'',links:l.join('\n')};})];};
const href=p=>p.id==='vote'||p.id==='staff'?'/'+p.id:'/s/'+p.id;
r.get('/api/store/pages',(req,res)=>res.json({success:true,pages:pages().filter(p=>!p.hidden).map(p=>({title:p.title,href:href(p),color:hex(p.color)?p.color:''}))}));
r.get('/api/store/votes',(req,res)=>res.json({success:true,votes:links(pages().find(p=>p.id==='vote')?.links)}));
r.get(['/vote','/staff'],(req,res,next)=>pages().some(p=>!p.hidden&&'/'+p.id===req.path.replace(/\/$/,''))?next():res.redirect('/'));
const blocksOf=p=>Array.isArray(p.blocks)?p.blocks:[...(p.text?[{type:'text',value:p.text}]:[]),...links(p.links).map(l=>({type:'button',value:l.name,url:l.link}))];
const block=k=>{const v=esc(k.value);if(k.type==='heading')return`<h2 style="margin:18px 0 8px">${v}</h2>`;
 if(k.type==='text')return`<p style="white-space:pre-wrap;line-height:1.7;margin:10px 0">${v}</p>`;
 if(k.type==='image'&&/^(https?:\/\/|\/)/.test(k.value))return`<img src="${v}" alt="" style="max-width:100%;border-radius:14px;display:block;margin:14px 0">`;
 if(k.type==='button'&&/^(https?:\/\/|\/)/.test(k.url))return`<a class="nav-btn" href="${esc(k.url)}" ${/^http/.test(k.url)?'target="_blank" rel="noopener"':''} style="display:inline-block;margin:6px 8px 6px 0;color:#fff;background:${hex(k.color)?k.color:'#6366f1'}">${v}</a>`;return'';};
r.get('/s/:id',(req,res)=>{const p=pages().find(p=>p.id===req.params.id&&!p.hidden);if(!p)return res.redirect('/');
 const body=`<div class="page"><h1 style="margin:0 0 14px">${esc(p.title)}</h1>${blocksOf(p).map(block).join('')}<div id="voteGrid" hidden></div></div>\n`;
 res.send(original('vote').replace('<head>','<head><base href="/vote/">').replace(/<title>[\s\S]*?<\/title>/,()=>`<title>${esc(p.title)}</title>`).replace(/<div class="page">[\s\S]*?(?=<div class="footer">)/,()=>body));});
r.get(A+'/pages',adm,(req,res)=>{const data=pages().map(p=>p.id==='vote'||p.id==='staff'?p:{...p,blocks:blocksOf(p)});
 res.send(page(`<div id="list"></div><button id="add">+ Add page</button><button id="s">Save all</button>${script}<script>
let P=${JSON.stringify(data).replace(/</g,'\\u003c')};
const el=(t,p,...k)=>{const e=Object.assign(document.createElement(t),p);e.append(...k);return e};
const input=(o,key,label,tag='input')=>el('div',{},el('small',{textContent:label}),el(tag,{className:'form-input',value:o[key]||'',rows:4,oninput:e=>o[key]=e.target.value}));
const btn=(t,fn)=>el('button',{className:'btn btn-primary',textContent:t,onclick:()=>{fn();draw()}});
const tools=(a,i)=>[btn('↑',()=>{if(i)[a[i-1],a[i]]=[a[i],a[i-1]]}),btn('↓',()=>{if(i<a.length-1)[a[i+1],a[i]]=[a[i],a[i+1]]}),btn('Delete',()=>{if(confirm('Delete?'))a.splice(i,1)})];
const color=(o,d)=>el('input',{type:'color',value:o.color||d,oninput:e=>o.color=e.target.value});
function upload(k){return el('input',{type:'file',accept:'image/*',onchange:e=>{const img=new Image();img.onload=()=>{const z=Math.min(1,1200/img.width),c=el('canvas',{width:img.width*z,height:img.height*z});c.getContext('2d').drawImage(img,0,0,c.width,c.height);
 post(location.pathname.replace('/pages','/image'),{data:c.toDataURL('image/webp',.85)}).then(r=>r.json()).then(d=>{k.value=d.url;draw()}).catch(()=>alert('Image upload failed'))};img.src=URL.createObjectURL(e.target.files[0])}})}
function blockBox(a,k,i){const box=el('div',{className:'c'},el('b',{textContent:k.type.toUpperCase()}));
 if(k.type==='image'){if(k.value)box.append(el('img',{src:k.value}));box.append(upload(k),input(k,'value','or image link'))}
 else if(k.type==='button')box.append(input(k,'value','Button text'),input(k,'url','Button link (https://... or /)'),color(k,'#6366f1'));
 else box.append(input(k,'value',k.type==='text'?'Text':'Heading',k.type==='text'?'textarea':'input'));
 box.append(el('div',{},...tools(a,i)));return box}
function draw(){list.replaceChildren(...P.map((p,i)=>{const box=el('div',{className:'c'},input(p,'title','Page title (also the button name)'),el('small',{textContent:'Menu button color '}),color(p,'#be123c'));
 if(p.id==='vote')box.append(input(p,'links','Vote links, one per line: Name | https://link','textarea'));
 else if(p.id==='staff')box.append(el('p',{textContent:'Staff members are edited in the Staff tab.'}));
 else{p.blocks=p.blocks||[];box.append(...p.blocks.map((k,j)=>blockBox(p.blocks,k,j)),el('div',{},...['heading','text','image','button'].map(t=>btn('+ '+t,()=>p.blocks.push({type:t,value:''})))),el('a',{href:'/s/'+p.id,target:'_blank',textContent:'Preview (save first)'}))}
 box.append(el('div',{},btn(p.hidden?'Show':'Hide',()=>p.hidden=!p.hidden),...tools(P,i)));return box}))}
add.onclick=()=>{P.push({id:'p'+Date.now(),title:'New page',blocks:[]});draw()};
s.onclick=async()=>alert((await post(location.pathname,{pages:P})).ok?'Saved':'Save failed');draw();
</script>`));});
r.post(A+'/pages',adm,(req,res)=>{if(!Array.isArray(req.body.pages))return res.sendStatus(400);put('pages',JSON.stringify(req.body.pages));res.send('ok');});
const theme=()=>{try{return JSON.parse(set('theme'))||{}}catch{return{}}};
const hex=v=>/^#[0-9a-f]{6}$/i.test(v);
r.get('/api/store/theme',(req,res)=>res.json({success:true,...theme()}));
const FIELDS=[['bg','Page background','#1b1a1b'],['bg2','Secondary background','#232327'],['card','Cards','#2a2a2e'],['card2','Card highlights','#303036'],['accent','Accent','#6366f1'],['text','Text','#ffffff'],['muted','Muted text','#9a9aaa'],['green','Green','#3dcc6e'],['gold','Secondary color (gold) and loading animation','#f5a623'],['catBg','All category cards','#2a2a2e'],['footer','Footer background','#151517']];
r.get(A+'/theme',adm,(req,res)=>{const t=theme(),cats=all('SELECT name FROM categories ORDER BY sort_order,id').map(c=>c.name);
 res.send(page(`<div id="list"></div><button id="s">Save</button><button id="x">Reset to default</button>${script}<script>
const F=${JSON.stringify(FIELDS)},C=${JSON.stringify(cats).replace(/</g,'\\u003c')},T=${JSON.stringify(t).replace(/</g,'\\u003c')};T.colors=T.colors||{};T.cats=T.cats||{};
const row=(label,obj,key,def)=>{const d=document.createElement('div');d.className='c';d.textContent=label+' ';const i=document.createElement('input');i.type='color';i.value=obj[key]||def;i.oninput=()=>obj[key]=i.value;d.append(i);list.append(d)};
F.forEach(f=>row(f[1],T.colors,f[0],f[2]));C.forEach(n=>row('Category: '+n,T.cats,n,T.colors.catBg||'#2a2a2e'));
const save=async b=>(await post(location.pathname,b)).ok;s.onclick=async()=>alert(await save(T)?'Saved':'Save failed');
x.onclick=async()=>{if(confirm('Reset all colors?')&&await save({colors:{},cats:{}}))location.reload()};
</script>`));});
r.post(A+'/theme',adm,(req,res)=>{const clean=o=>Object.fromEntries(Object.entries(o||{}).filter(([,v])=>hex(v)));put('theme',JSON.stringify({colors:clean(req.body.colors),cats:clean(req.body.cats)}));res.send('ok');});
const NAMES={terms:'Terms & Conditions',privacy:'Privacy Policy',refund:'Refund Policy'},DC='https://discord.gg/hyperxwebstore';
const policies=()=>{let p={};try{p=JSON.parse(set('policies'))||{}}catch{}return{discord:p.discord||DC,items:p.items||{}};};
const original=n=>require('fs').readFileSync(require('path').join(__dirname,'..',n,'index.html'),'utf8');
const plain=n=>(original(n).split(/<footer/i)[0].split(/<body[^>]*>/i)[1]||'').replace(/<(script|style|nav|header)[\s\S]*?<\/\1>/gi,'').replace(/<\/(p|h\d|li|div)>/gi,'\n').replace(/<[^>]+>/g,'').replace(/&amp;/g,'&').split('\n').map(l=>l.trim()).filter(Boolean).join('\n');
r.get('/api/store/policies',(req,res)=>{const p=policies();res.json({success:true,hidden:Object.keys(NAMES).filter(n=>p.items[n]?.hidden)});});
r.get(['/terms','/privacy','/refund'],(req,res)=>{const n=req.path.replace(/\//g,''),p=policies(),x=p.items[n]||{};if(x.hidden)return res.redirect('/');
 if(!x.text)return res.send(original(n).replace('<head>','<head><base href="/'+n+'/">').replace(/(https?:\/\/)?discord\.gg\/[\w-]+/g,()=>esc(p.discord)).replace(/<a (?![^>]*href)(?=(?:(?!<\/a>)[\s\S])*?discord)/gi,()=>'<a href="'+esc(p.discord)+'" target="_blank" rel="noopener" '));
 res.send(page(`<p><a href="/">← Back to store</a></p><h2>${NAMES[n]}</h2><div class="c" style="white-space:pre-wrap">${esc(x.text)}</div><p><a href="${esc(p.discord)}" target="_blank" rel="noopener">Contact us on Discord</a></p>`));});
r.get(A+'/policies',adm,(req,res)=>{const p=policies(),data={discord:p.discord,items:{}},defs={};for(const n in NAMES){defs[n]=plain(n);data.items[n]={text:p.items[n]?.text||'',hidden:!!p.items[n]?.hidden};}
 const json=v=>JSON.stringify(v).replace(/</g,'\\u003c');
 res.send(page(`<div class="c">Discord link<input id="d"></div>${Object.entries(NAMES).map(([n,t])=>`<div class="c"><b>${t}</b><textarea id="t_${n}" rows="10"></textarea><label><input type="checkbox" id="h_${n}"> Remove this page</label></div>`).join('')}<button id="s">Save</button>${script}<script>
const D=${json(data)},F=${json(defs)};d.value=D.discord;const $=i=>document.getElementById(i);
for(const n in D.items){$('t_'+n).value=D.items[n].text||F[n];$('h_'+n).checked=D.items[n].hidden}
s.onclick=async()=>{const items={};for(const n in D.items){const v=$('t_'+n).value.trim();items[n]={text:v===F[n]?'':v,hidden:$('h_'+n).checked}}alert((await post(location.pathname,{discord:d.value.trim(),items})).ok?'Saved':'Enter a valid https:// Discord link')};
</script>`));});
r.post(A+'/policies',adm,(req,res)=>{const{discord,items}=req.body;if(!/^https:\/\/\S+$/.test(discord)||!items)return res.sendStatus(400);put('policies',JSON.stringify({discord,items}));res.send('ok');});
r.get(A+'/connect',adm,(req,res)=>{const url=(req.get('x-forwarded-proto')||req.protocol)+'://'+req.get('host');
 res.send(page(`<div class="c"><b>How to connect a Minecraft server</b><ol><li>Create the server here first.</li><li>Put HyperxStore.jar in that server's <b>plugins</b> folder and start it once.</li><li>Open <b>plugins/HyperxStore/config.yml</b>.</li><li>Replace its contents with the block for that server below.</li><li>Restart the Minecraft server.</li></ol>Every server has its own pairing code. Keep it secret.</div>${all('SELECT id,name FROM servers ORDER BY id').map(s=>`<div class="c"><b>${esc(s.name)}</b><pre style="white-space:pre-wrap;word-break:break-all">${esc(`server: ${JSON.stringify(s.name)}\npairing-code: "${codeFor(s.id)}"\nurl: "${url}"`)}</pre><button>Copy</button></div>`).join('')}<script>document.querySelectorAll('pre+button').forEach(b=>b.onclick=()=>navigator.clipboard.writeText(b.previousElementSibling.textContent).then(()=>b.textContent='Copied'))</script>`));});
const notFound=()=>original('vote').replace('<head>','<head><base href="/vote/">').replace(/<title>[\s\S]*?<\/title>/,'<title>Page not found</title>').replace(/<div class="page">[\s\S]*?(?=<div class="footer">)/,()=>`<div class="page"><div id="voteGrid" hidden></div></div><div style="position:fixed;inset:0;z-index:100000;background:rgba(0,0,0,.75);display:flex;align-items:center;justify-content:center;padding:20px"><div style="background:var(--card);border:2px solid var(--gold);border-radius:18px;padding:28px;text-align:center;max-width:340px"><div style="font-size:56px;font-weight:900;color:var(--gold)">404</div><h2 style="margin:6px 0">Page not found</h2><p style="color:var(--muted);margin-bottom:18px">The page you typed does not exist.</p><a class="nav-btn" href="/" style="display:inline-block;color:#fff;background:var(--accent)">Back to store</a></div></div>\n`);
module.exports={notFound:()=>notFound(),router:r,start};
