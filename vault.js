const crypto=require('crypto'),MAGIC=Buffer.from('HXDB1');let k;
const key=()=>k||(k=crypto.scryptSync(process.env.CRED_KEY||process.env.ADMIN_PASSWORD,'hx-db'+(process.env.RENDER_SERVICE_ID||''),32));
exports.seal=data=>{const iv=crypto.randomBytes(12),c=crypto.createCipheriv('aes-256-gcm',key(),iv),body=Buffer.concat([c.update(data),c.final()]);return Buffer.concat([MAGIC,iv,c.getAuthTag(),body]);};
exports.open=buf=>{if(!buf.subarray(0,5).equals(MAGIC))return buf;
 try{const d=crypto.createDecipheriv('aes-256-gcm',key(),buf.subarray(5,17));d.setAuthTag(buf.subarray(17,33));return Buffer.concat([d.update(buf.subarray(33)),d.final()]);}
 catch{throw new Error('Cannot decrypt the database. Restore the previous ADMIN_PASSWORD.');}};
