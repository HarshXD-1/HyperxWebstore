// optional: keeps store.db in Postgres so restarts and redeploys don't erase it
const fs=require('fs'),url=process.env.DATABASE_URL;let pool,timer,latest;
const db=()=>pool||(pool=new(require('pg').Pool)({connectionString:url}));
exports.restore=async file=>{if(!url)return;await db().query('CREATE TABLE IF NOT EXISTS hx_backup(id int PRIMARY KEY,data bytea)');
 const{rows}=await db().query('SELECT data FROM hx_backup WHERE id=1');if(rows[0])fs.writeFileSync(file,rows[0].data);};
const flush=()=>{clearTimeout(timer);timer=null;return db().query('INSERT INTO hx_backup VALUES(1,$1) ON CONFLICT(id) DO UPDATE SET data=$1',[latest]).catch(e=>console.error('Backup:',e.message));};
exports.backup=buf=>{if(!url)return;latest=buf;if(!timer)timer=setTimeout(flush,2000);};
process.on('SIGTERM',async()=>{if(timer)await flush();process.exit(0);});
