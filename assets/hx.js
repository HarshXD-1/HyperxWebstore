(function(){
const root=document.documentElement;root.style.visibility='hidden';
let pending=0,timer;const show=()=>{fixIp();root.style.visibility='visible';};
const idle=()=>{clearTimeout(timer);timer=setTimeout(()=>{if(!pending)show();},400);};
const f=window.fetch;window.fetch=(...a)=>{pending++;return f(...a).finally(()=>{pending--;idle();});};
setTimeout(show,6000);
function fixIp(){const ip=document.getElementById('navServerIp'),none=!ip||/hyperxstore/i.test(ip.textContent);
 document.querySelectorAll('.server-ip-badge,.footer-server-ip').forEach(e=>e.style.display=none?'none':'');}
document.addEventListener('error',e=>{if(e.target.tagName==='IMG'&&/hyperxstore\.png/.test(e.target.src))e.target.style.display='none';},true);
document.addEventListener('click',e=>{const a=e.target.closest&&e.target.closest('a[href]');
 if(a&&a.origin===location.origin&&a.pathname.endsWith('/index.html')){e.preventDefault();location.href=a.pathname.slice(0,-10)||'/';}},true);
function uploader(){document.querySelectorAll('#mcIcon,#mpImage,#msmImage,#msrIcon,#storeLogo').forEach(input=>{
 if(input.dataset.hx)return;input.dataset.hx=1;const pick=document.createElement('input');pick.type='file';pick.accept='image/*';pick.style.marginTop='6px';
 pick.onchange=()=>{const img=new Image();img.onload=()=>{const k=Math.min(1,600/Math.max(img.width,img.height)),c=document.createElement('canvas');
  c.width=img.width*k;c.height=img.height*k;c.getContext('2d').drawImage(img,0,0,c.width,c.height);input.value=c.toDataURL('image/webp',0.85);
  URL.revokeObjectURL(img.src);input.dispatchEvent(new Event('input',{bubbles:true}));input.dispatchEvent(new Event('change',{bubbles:true}));};img.src=URL.createObjectURL(pick.files[0]);};
 input.after(pick);});}
document.addEventListener('DOMContentLoaded',()=>{uploader();new MutationObserver(uploader).observe(document.body,{childList:true,subtree:true});idle();});
})();
