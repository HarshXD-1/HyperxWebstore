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
const plug=(req,res,n)=>req.get('X-Pair-Code')===E.PAIRING_CODE?n():res.sendStatus(401);
const esc=t=>String(t??'').replace(/[&<>"]/g,c=>'&#'+c.charCodeAt(0)+';');
let server={seen:0,players:0,tps:0};
function start(){for(const t of ['set(k TEXT UNIQUE,v TEXT)','done(pid TEXT UNIQUE)','img(id TEXT UNIQUE,data TEXT)','pay(pid TEXT UNIQUE,utr TEXT UNIQUE,method TEXT,proof TEXT)'])q('CREATE TABLE IF NOT EXISTS hx_'+t);
 let busy=false;setInterval(async()=>{if(busy)return;busy=true;try{await fampay()}catch(e){console.error('FamPay:',e.message)}busy=false},45000);}
function approve(pid){const o=one("SELECT * FROM purchases WHERE purchase_id=? AND status='pending'",pid);if(!o)return;
 q("UPDATE purchases SET status='completed' WHERE purchase_id=?",pid);
 if(one('SELECT 1 AS x FROM top_buyers WHERE mc_username=?',o.mc_username))q('UPDATE top_buyers SET total_spent=total_spent+? WHERE mc_username=?',o.amount,o.mc_username);
 else q('INSERT INTO top_buyers (mc_username,mc_uuid,total_spent,slot_order) VALUES (?,?,?,?)',o.mc_username,o.mc_uuid,o.amount,(one('SELECT MAX(slot_order) AS m FROM top_buyers')?.m||0)+1);}
// these two marked orders paid without any proof
r.all(['/api/payment/verify','/api/payment/callback'],(req,res)=>res.sendStatus(410));
r.get('/api/admin/heartbeat',(req,res)=>res.json({success:true,online:Date.now()-server.seen<90000,players:server.players,tps:server.tps}));
r.get('/api/plugin/queue',plug,(req,res)=>{server={seen:Date.now(),players:+req.get('X-Players')||0,tps:+req.get('X-TPS')||0};
 res.json(all("SELECT * FROM purchases WHERE status='completed' AND purchase_id NOT IN (SELECT pid FROM hx_done)").filter(o=>/^\.?\w{1,16}$/.test(o.mc_username)).map(o=>{let commands=[];
  for(const i of JSON.parse(o.items||'[]')){const perk=one('SELECT commands FROM perks WHERE id=?',i.perk_id);let list=[];try{list=JSON.parse(perk?.commands||'[]')}catch{list=String(perk.commands).split('\n')}
   for(let n=0;n<Math.min(+i.quantity||1,64);n++)for(const c of [].concat(list)){const t=String(c.command||c).trim().replace(/^\//,'').replace(/\{(player|username)\}|%player%/g,o.mc_username);if(t)commands.push(t);}}
  return{id:o.purchase_id,commands};}).filter(o=>o.commands.length));});
r.post('/api/plugin/done',plug,(req,res)=>{q('INSERT OR IGNORE INTO hx_done VALUES(?)',String(req.query.id));res.sendStatus(200);});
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
 res.send(page(`<h2>Payments</h2><div class="c">${inp('upi','UPI ID')}QR image<input type="file" id="qrf" accept="image/*">${set('qr')?`<img src="${esc(set('qr'))}">`:''}${box('manual','Manual QR on')}${box('fampay','FamPay auto on')}${inp('email','FamPay Gmail')}${inp('pass','Gmail App Password',set('pass')?'********':'')}${inp('sender','FamPay sender domain',set('sender')||'famapp.in')}<button id="s">Save</button></div><div class="c">Plugin pairing code:<br><b>${esc(E.PAIRING_CODE)}</b></div><h3>Pending</h3>${all("SELECT h.*,p.amount,p.mc_username FROM hx_pay h JOIN purchases p ON p.purchase_id=h.pid WHERE p.status='pending'").map(o=>`<div class="c">${esc(o.mc_username)} ₹${esc(o.amount)} (${o.method})<br>UTR ${esc(o.utr)}${o.proof?`<img src="${o.proof}">`:''}<button data-id="${esc(o.pid)}" data-ok="1">Approve</button><button data-id="${esc(o.pid)}" data-ok="">Reject</button></div>`).join('')||'No pending orders'}${script}<script>let qr;qrf.onchange=()=>read(qrf.files[0],x=>qr=x);s.onclick=async()=>{const b={qr};for(const k of ['upi','email','pass','sender'])b[k]=document.getElementById(k).value.trim();for(const k of ['manual','fampay'])b[k]=document.getElementById(k).checked?'1':'';alert((await post(location.pathname,b)).ok?'Saved':'Failed')};document.querySelectorAll('[data-id]').forEach(e=>e.onclick=async()=>{if(confirm(e.textContent+'?')){await post(location.pathname+'/order',e.dataset);location.reload()}})</script>`));});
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
const links=t=>t.split('\n').map(l=>{const[name,link]=l.split('|').map(x=>(x||'').trim());return{name,link};}).filter(v=>v.name&&/^https?:\/\//.test(v.link));
const votes=()=>links(set('votes'));
const sections=()=>set('sections').split(/^#/m).slice(1).map(b=>{const[title,...rest]=b.split('\n');return{title:title.trim(),items:links(rest.join('\n'))};}).filter(x=>x.title);
r.get('/api/store/sections',(req,res)=>res.json({success:true,sections:sections().map(x=>x.title)}));
r.get('/s/:n',(req,res)=>{const x=sections()[+req.params.n];if(!x)return res.redirect('/');res.send(page(`<p><a href="/">← Back to store</a></p><h2>${esc(x.title)}</h2>${x.items.map(v=>`<div class="c"><a href="${esc(v.link)}" target="_blank" rel="noopener">${esc(v.name)}</a></div>`).join('')}`));});
r.get('/api/store/votes',(req,res)=>res.json({success:true,votes:votes()}));
r.get(A+'/votes',adm,(req,res)=>res.send(page(`<div class="c">Vote links, one per line: Name | https://link<textarea id="t" rows="6">${esc(set('votes'))}</textarea></div><div class="c">Custom sections. Start each with #Title, then lines of Name | https://link<textarea id="x" rows="8">${esc(set('sections'))}</textarea></div><button id="s">Save</button>${script}<script>s.onclick=async()=>alert((await post(location.pathname,{votes:t.value,sections:x.value})).ok?'Saved':'Failed')</script>`)));
r.post(A+'/votes',adm,(req,res)=>{put('votes',String(req.body.votes||''));put('sections',String(req.body.sections||''));res.send('ok');});
module.exports={router:r,start};
