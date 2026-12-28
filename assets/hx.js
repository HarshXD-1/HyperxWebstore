(function(){
const root=document.documentElement,load=document.createElement('div');
load.innerHTML='<style>#hxl{position:fixed;inset:0;z-index:2147483647;background:#0b0d18;display:flex;flex-direction:column;gap:16px;align-items:center;justify-content:center;color:#ffb347;font:700 13px system-ui;letter-spacing:.3em}#hxl i{width:52px;height:52px;border-radius:12px;background:linear-gradient(135deg,#ff8c00,#ff4500);animation:hxs 1s ease-in-out infinite}@keyframes hxs{50%{transform:rotate(180deg) scale(.6);border-radius:50%}}body:has(#serverDropdown.show) .server-ip-badge{visibility:hidden}</style><div id="hxl"><i></i>LOADING</div>';
root.appendChild(load);
try{const th=JSON.parse(localStorage.getItem('hx_theme')||'{}'),css=document.createElement('style');
css.textContent=(th.bg?'#hxl{background:'+th.bg+'!important}':'')+(th.gold?'#hxl{color:'+th.gold+'!important}#hxl i{background:'+th.gold+'!important}':'');load.insertBefore(css,load.querySelector('#hxl'));}catch{}const spin=on=>load.lastChild.style.display=on?'flex':'none';
window.addEventListener('beforeunload',()=>spin(true));window.addEventListener('pageshow',e=>{if(e.persisted)spin(false)});
let pending=0,timer;const show=()=>{fixIp();spin(false);};
const idle=()=>{clearTimeout(timer);timer=setTimeout(()=>{if(!pending)show();},400);};
const f=window.fetch;window.fetch=(...a)=>{pending++;return f(...a).then(async res=>{
 if(String(a[0]).includes('/api/payment/direct-request')){const d=await res.clone().json().catch(()=>({}));if(d.success){localStorage.removeItem('xss_cart');location.href='/pay?id='+encodeURIComponent(d.purchaseId);return new Promise(()=>{});}}
 return res;}).finally(()=>{pending--;idle();});};
async function extras(){const get=u=>f(u).then(r=>r.json());const hero=document.getElementById('heroLogoImg');
 if(hero){const c=(await get('/api/store/config')).config;if(c.store_logo){hero.src=c.store_logo;hero.style.display='';}}
 const pill=document.getElementById('serverOnlinePill');if(pill){const h=await get('/api/admin/heartbeat');if(h.online){pill.style.setProperty('display','inline-flex','important');pill.textContent=h.players+' Playing | TPS '+h.tps.toFixed(1);}}
}
// admin: drop stale browser copies, and reload real server data after every change
if(document.currentScript&&!/\/(payments|votes)$/.test(location.pathname))Object.keys(localStorage).filter(k=>k.startsWith('xss_admin_')&&!k.includes('auth')).forEach(k=>localStorage.removeItem(k));
function syncAdmin(){if(typeof window.loadFromAPI!=='function')return;const api=window.apiFetch;window.apiFetch=async(u,o={})=>{const d=await api(u,o);if(o.method&&o.method!=='GET'&&!u.includes('logout')){if(!d.success)alert(d.message||'Save failed');setTimeout(window.loadFromAPI,300);const fr=document.getElementById('hxConnect');if(fr)fr.src=fr.getAttribute('src');}return d;};
}
async function sectionButtons(){const old=[...document.querySelectorAll('a.nav-btn[href="/vote"],a.nav-btn[href="/staff"]')];if(!old.length)return;
 const d=await (await fetch('/api/store/pages')).json();
 d.pages.forEach(p=>{const a=old[0].cloneNode(false);if(p.href==='/staff')a.style.background='rgb(139,92,246)';if(p.color)a.style.background=p.color;a.href=p.href;a.textContent=p.title;old[0].before(a);});old.forEach(e=>e.remove());}
async function applyTheme(){if(document.querySelector('.nav-item[data-page]'))return;
 const t=await (await fetch('/api/store/theme')).json(),c=t.colors||{},cats=t.cats||{};
 localStorage.setItem('hx_theme',JSON.stringify(c));
 let css='html:root{'+Object.entries(c).filter(([k])=>k!=='catBg'&&k!=='footer').map(([k,v])=>'--'+k+':'+v).join(';')+'}';
 if(c.bg)css+='body{background:'+c.bg+'!important}';if(c.catBg)css+='.cat-card{background:'+c.catBg+'!important}';if(c.footer)css+='footer,.footer{background:'+c.footer+'!important}';
 document.head.appendChild(Object.assign(document.createElement('style'),{textContent:css}));
 const paint=()=>document.querySelectorAll('.cat-card').forEach(e=>{const n=e.querySelector('.cat-card-name');const col=n&&cats[n.textContent.trim()];if(col)e.style.setProperty('background',col,'important');});
 paint();new MutationObserver(paint).observe(document.body,{childList:true,subtree:true});}
async function hidePolicies(){if(document.querySelector('.nav-item[data-page]'))return;const d=await (await fetch('/api/store/policies')).json();
 d.hidden.forEach(n=>document.querySelectorAll('a[href*="'+n+'"]').forEach(a=>a.remove()));}
window.addEventListener('load',()=>{hidePolicies().catch(()=>{});applyTheme().catch(()=>{});sectionButtons().catch(()=>{});syncAdmin();extras().catch(()=>{});});
setTimeout(show,6000);
function fixIp(){const badge=document.getElementById('serverIpBadge'),menu=document.getElementById('serverDropdown');
 if(badge&&menu){const box=menu.parentElement;box.after(badge);badge.style.cssText='position:static;display:inline-flex;margin:0 8px;transform:none;vertical-align:middle';box.style.display='inline-block';}}
document.addEventListener('error',e=>{if(e.target.tagName==='IMG'&&/hyperxstore\.png/.test(e.target.src))e.target.style.display='none';},true);
function uploader(){document.querySelectorAll('#mcIcon,#mpImage,#msmImage,#msrIcon,#storeLogo,#heroBanner,#msmImage,#msrIcon').forEach(input=>{
 if(input.dataset.hx)return;input.dataset.hx=1;const pick=document.createElement('input');pick.type='file';pick.accept='image/*';pick.style.marginTop='6px';
 pick.onchange=()=>{const img=new Image();img.onload=()=>{const k=Math.min(1,600/Math.max(img.width,img.height)),c=document.createElement('canvas');
  c.width=img.width*k;c.height=img.height*k;c.getContext('2d').drawImage(img,0,0,c.width,c.height);fetch(location.pathname.replace(/\/$/,'')+'/image',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({data:c.toDataURL('image/webp',0.85)})}).then(r=>r.json()).then(d=>{input.value=location.origin+d.url;input.dispatchEvent(new Event('change',{bubbles:true}));}).catch(()=>alert('Image upload failed'));
  URL.revokeObjectURL(img.src);input.dispatchEvent(new Event('input',{bubbles:true}));input.dispatchEvent(new Event('change',{bubbles:true}));};img.src=URL.createObjectURL(pick.files[0]);};
 input.after(pick);});}
document.addEventListener('DOMContentLoaded',()=>{uploader();new MutationObserver(uploader).observe(document.body,{childList:true,subtree:true});idle();});
})();
