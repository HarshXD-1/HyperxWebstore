(function(){
const root=document.documentElement,load=document.createElement('div');
load.innerHTML='<style>#hxl{position:fixed;inset:0;z-index:2147483647;background:#0b0d18;display:flex;flex-direction:column;gap:16px;align-items:center;justify-content:center;color:#ffb347;font:700 13px system-ui;letter-spacing:.3em}#hxl i{width:52px;height:52px;border-radius:12px;background:linear-gradient(135deg,#ff8c00,#ff4500);animation:hxs 1s ease-in-out infinite}@keyframes hxs{50%{transform:rotate(180deg) scale(.6);border-radius:50%}}body:has(#serverDropdown.show) .server-ip-badge{visibility:hidden}</style><div id="hxl"><i></i>LOADING</div>';
root.appendChild(load);const spin=on=>load.lastChild.style.display=on?'flex':'none';
window.addEventListener('beforeunload',()=>spin(true));window.addEventListener('pageshow',e=>{if(e.persisted)spin(false)});
let pending=0,timer;const show=()=>{fixIp();spin(false);};
const idle=()=>{clearTimeout(timer);timer=setTimeout(()=>{if(!pending)show();},400);};
const f=window.fetch;window.fetch=(...a)=>{pending++;return f(...a).then(async res=>{
 if(String(a[0]).includes('/api/payment/direct-request')){const d=await res.clone().json().catch(()=>({}));if(d.success){localStorage.removeItem('xss_cart');location.href='/pay?id='+encodeURIComponent(d.purchaseId);return new Promise(()=>{});}}
 return res;}).finally(()=>{pending--;idle();});};
async function extras(){const get=u=>f(u).then(r=>r.json());const hero=document.getElementById('heroLogoImg');
 if(hero){const c=(await get('/api/store/config')).config;if(c.store_logo){hero.src=c.store_logo;hero.style.display='';}}
 const pill=document.getElementById('serverOnlinePill');if(pill){const h=await get('/api/admin/heartbeat');if(h.online){pill.style.setProperty('display','inline-flex','important');pill.textContent=h.players+' Playing | TPS '+h.tps.toFixed(1);}}
 const nav=document.querySelector('.nav-item[data-page="checkout"]');if(nav&&!document.getElementById('hxp')){const a=document.createElement('a');a.id='hxp';a.className='nav-item';a.href=location.pathname.replace(/\/$/,'')+'/payments';a.textContent='💳 Payments (FamPay / QR)';nav.before(a);}}
// admin: drop stale browser copies, and reload real server data after every change
if(document.currentScript&&!/\/(payments|votes)$/.test(location.pathname))Object.keys(localStorage).filter(k=>k.startsWith('xss_admin_')&&!k.includes('auth')).forEach(k=>localStorage.removeItem(k));
function syncAdmin(){if(typeof window.loadFromAPI!=='function')return;const api=window.apiFetch;window.apiFetch=async(u,o={})=>{const d=await api(u,o);if(o.method&&o.method!=='GET'&&!u.includes('logout')){if(!d.success)alert(d.message||'Save failed');setTimeout(window.loadFromAPI,300);}return d;};
 const nav=document.querySelector('.nav-item[data-page="checkout"]');if(nav){const a=document.createElement('a');a.className='nav-item';a.href=location.pathname.replace(/\/$/,'')+'/votes';a.textContent='🗳️ Vote Links';nav.before(a);}}
window.addEventListener('load',()=>{syncAdmin();extras().catch(()=>{});});
setTimeout(show,6000);
function fixIp(){const ip=document.getElementById('navServerIp'),none=!ip||/hyperxstore/i.test(ip.textContent);
 document.querySelectorAll('.server-ip-badge,.footer-server-ip').forEach(e=>e.style.display=none?'none':'');}
document.addEventListener('error',e=>{if(e.target.tagName==='IMG'&&/hyperxstore\.png/.test(e.target.src))e.target.style.display='none';},true);
document.addEventListener('click',e=>{const a=e.target.closest&&e.target.closest('a[href]');
 if(a&&a.origin===location.origin&&a.pathname.endsWith('/index.html')){e.preventDefault();location.href=a.pathname.slice(0,-10)||'/';}},true);
function uploader(){document.querySelectorAll('#mcIcon,#mpImage,#msmImage,#msrIcon,#storeLogo,#heroBanner,#msmImage,#msrIcon').forEach(input=>{
 if(input.dataset.hx)return;input.dataset.hx=1;const pick=document.createElement('input');pick.type='file';pick.accept='image/*';pick.style.marginTop='6px';
 pick.onchange=()=>{const img=new Image();img.onload=()=>{const k=Math.min(1,600/Math.max(img.width,img.height)),c=document.createElement('canvas');
  c.width=img.width*k;c.height=img.height*k;c.getContext('2d').drawImage(img,0,0,c.width,c.height);fetch(location.pathname.replace(/\/$/,'')+'/image',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({data:c.toDataURL('image/webp',0.85)})}).then(r=>r.json()).then(d=>{input.value=location.origin+d.url;input.dispatchEvent(new Event('change',{bubbles:true}));}).catch(()=>alert('Image upload failed'));
  URL.revokeObjectURL(img.src);input.dispatchEvent(new Event('input',{bubbles:true}));input.dispatchEvent(new Event('change',{bubbles:true}));};img.src=URL.createObjectURL(pick.files[0]);};
 input.after(pick);});}
document.addEventListener('DOMContentLoaded',()=>{uploader();new MutationObserver(uploader).observe(document.body,{childList:true,subtree:true});idle();});
})();
