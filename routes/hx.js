const r=require('express').Router(),{getDb:db}=require('../db');
const E=process.env,adm=(q,s,n)=>q.session&&q.session.admin?n():s.redirect('/admin/login');
const plug=(q,s,n)=>q.get('X-Pair-Code')===E.PAIRING_CODE?n():s.sendStatus(401);
function setup(){for(const t of ['commands(perk TEXT,command TEXT)','done(pid TEXT UNIQUE)','utr(pid TEXT UNIQUE,utr TEXT UNIQUE)'])db().prepare('CREATE TABLE IF NOT EXISTS hx_'+t).run();}
// old routes marked orders paid without any proof
r.all(['/api/payment/verify','/api/payment/callback'],(q,s)=>s.sendStatus(410));
r.get('/api/plugin/queue',plug,(q,s)=>{const cmds=db().prepare('SELECT * FROM hx_commands').all();
 s.json(db().prepare("SELECT * FROM purchases WHERE status='completed' AND purchase_id NOT IN (SELECT pid FROM hx_done)").all()
 .filter(p=>/^\.?\w{1,16}$/.test(p.mc_username)).map(p=>({id:p.purchase_id,commands:JSON.parse(p.items||'[]').flatMap(i=>cmds.filter(c=>c.perk===i.name).map(c=>c.command.replaceAll('{player}',p.mc_username)))})).filter(o=>o.commands.length));});
r.post('/api/plugin/done',plug,(q,s)=>{db().prepare('INSERT OR IGNORE INTO hx_done VALUES(?)').run(String(q.query.id));s.sendStatus(200);});
const page=(b)=>'<meta name="viewport" content="width=device-width"><body style="font-family:sans-serif;max-width:480px;margin:2em auto">'+b;
const esc=t=>String(t).replace(/[&<>"]/g,c=>'&#'+c.charCodeAt(0)+';');
r.get('/hx/commands',adm,(q,s)=>s.send(page('<h2>Commands</h2><form method="post"><input name="perk" placeholder="Exact package name" required><input name="command" placeholder="lp user {player} parent add vip" required><button>Add</button></form>'+db().prepare('SELECT * FROM hx_commands').all().map(c=>`<p>${esc(c.perk)}: ${esc(c.command)}</p>`).join('')+'<p>Pairing code: <b>'+esc(E.PAIRING_CODE)+'</b></p>')));
r.post('/hx/commands',adm,(q,s)=>{if(q.get('origin')&&new URL(q.get('origin')).host!==q.get('host'))return s.sendStatus(403);db().prepare('INSERT INTO hx_commands VALUES(?,?)').run(q.body.perk,q.body.command.replace(/^\//,''));s.redirect('/hx/commands');});
r.get('/hx/pay',(q,s)=>s.send(page('<h2>Payment verify</h2><form method="post"><input name="pid" placeholder="Order ID" required><input name="utr" placeholder="UTR / Transaction ID" required minlength="10"><button>Submit</button></form>')));
r.post('/hx/pay',(q,s)=>{try{db().prepare('INSERT INTO hx_utr VALUES(?,?)').run(q.body.pid,q.body.utr.trim());s.send('Received. Auto check 1 minute me hoga.');}catch{s.status(400).send('Order ya UTR pehle use ho chuka hai');}});
async function poll(){const {ImapFlow}=require('imapflow');const c=new ImapFlow({host:'imap.gmail.com',port:993,secure:true,logger:false,auth:{user:E.GMAIL_USER,pass:E.GMAIL_APP_PASSWORD}});
 c.on('error',()=>{});await c.connect();const lock=await c.getMailboxLock('INBOX');
 try{const from=E.FAMPAY_SENDER||'famapp.in';
  for(const o of db().prepare("SELECT u.pid,u.utr,p.amount FROM hx_utr u JOIN purchases p ON p.purchase_id=u.pid WHERE p.status!='completed'").all()){
   const ids=await c.search({from,body:o.utr,since:new Date(Date.now()-2*864e5)});if(!ids||!ids.length)continue;
   for await(const m of c.fetch(ids,{source:true})){const raw=m.source.toString().replace(/=\r?\n/g,'');
    const head=raw.split(/\r?\n\r?\n/)[0];const auth=(head.match(/^Authentication-Results: mx\.google\.com;[\s\S]*?(?=\r?\n\S)/m)||[''])[0];
    const amt=[...raw.matchAll(/(?:₹|=E2=82=B9|Rs\.?|INR)\s*([\d,]+(?:\.\d+)?)/g)].map(x=>+x[1].replace(/,/g,''));
    if(/dmarc=pass/.test(auth)&&auth.includes(from)&&/received/i.test(raw)&&amt[0]===o.amount)db().prepare("UPDATE purchases SET status='completed' WHERE purchase_id=?").run(o.pid);}}
 }finally{lock.release();await c.logout();}}
function start(){setup();if(E.GMAIL_USER){let busy=false;setInterval(async()=>{if(busy)return;busy=true;try{await poll()}catch(e){console.error('FamPay:',e.message)}busy=false},45000);}}
module.exports={router:r,start};
