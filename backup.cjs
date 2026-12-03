'use strict';
const fs=require('node:fs');
const path=require('node:path');
const {DatabaseSync}=require('node:sqlite');

const LEGACY='--legacy';
function checkId(id){
 if(id!==LEGACY&&!(typeof id==='string'&&/^[a-z][a-z0-9-]{0,39}$/.test(id)))throw Error('请提供正确的工作区标识；单工作区请用 --legacy');
}
function readOnly(file){
 const stat=fs.lstatSync(file);
 if(!stat.isFile())throw Error('源必须是常规数据库文件，不接受符号链接');
 const db=new DatabaseSync(file,{readOnly:true});
 try{db.exec('PRAGMA busy_timeout=5000; PRAGMA trusted_schema=OFF;');return db;}
 catch(err){db.close();throw err;}
}
function inspectDb(db,id){
 const check=db.prepare('PRAGMA quick_check').all();
 if(check.length!==1||check[0].quick_check!=='ok')throw Error('数据库完整性检查未通过');
 const tables=new Set(db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map(r=>r.name));
 if(!tables.has('state')||!tables.has('audit'))throw Error('不是支持的 ERP 数据库');
 if(tables.has('workspace_identity')){
  const ids=db.prepare('SELECT id FROM workspace_identity').all();
  if(id===LEGACY||ids.length!==1||ids[0].id!==id)throw Error('数据库工作区与指定标识不匹配');
 }else if(id!==LEGACY)throw Error('数据库工作区与指定标识不匹配；未分库的旧库须用 --legacy');
 const states=db.prepare('SELECT id,version,payload FROM state').all();
 if(states.length!==1||states[0].id!==1||!Number.isSafeInteger(states[0].version)||states[0].version<0)throw Error('业务状态版本不合法');
 const {version,payload}=states[0];
 const state=JSON.parse(payload);
 if(!state||!Array.isArray(state.orders)||!Array.isArray(state.receipts)||!Array.isArray(state.moves)||!Array.isArray(state.actions))throw Error('业务状态不合法');
 const audit=db.prepare('SELECT COUNT(*) AS count, COALESCE(MAX(version),0) AS newest, COUNT(DISTINCT version) AS versions FROM audit').get();
 if(audit.count!==version||audit.newest!==version||audit.versions!==version)throw Error('业务版本和操作日志不一致');
 return {workspace:id===LEGACY?'default':id,version,orders:state.orders.length,auditEntries:audit.count};
}
function inspectFile(file,id){
 checkId(id);
 const db=readOnly(file);
 try{db.exec('BEGIN');return inspectDb(db,id);}
 finally{db.close();}
}
function rejectTarget(target){
 for(const suffix of ['', '-journal','-wal','-shm']){
  try{fs.lstatSync(target+suffix);}
  catch(err){if(err.code==='ENOENT')continue;throw err;}
  throw Error('目标已有数据库或日志，拒绝覆盖');
 }
}
function snapshot(source,target,id){
 checkId(id);
 if(path.resolve(source)===path.resolve(target))throw Error('源与目标不能相同');
 rejectTarget(target);
 const db=readOnly(source);
 let staging;
 try{
  // Identity check is repeated on the finished image. VACUUM INTO reads a consistent snapshot including committed WAL transactions.
  const owner=db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='workspace_identity'").get();
  if(id!==LEGACY&&(!owner||db.prepare('SELECT id FROM workspace_identity').get()?.id!==id))throw Error('数据库工作区与指定标识不匹配');
  if(id===LEGACY&&owner)throw Error('数据库工作区与指定标识不匹配');
  staging=fs.mkdtempSync(path.join(path.dirname(target),'.erp-image-'));
  const output=path.join(staging,'image.sqlite');
  db.prepare('VACUUM INTO ?').run(output);
  const report=inspectFile(output,id);
  fs.chmodSync(output,0o600);
  const fd=fs.openSync(output,'r+');
  try{fs.fsyncSync(fd);}finally{fs.closeSync(fd);}
  rejectTarget(target);
  // A same-filesystem hard link publishes the complete image without replacing an existing path.
  fs.linkSync(output,target);
  return report;
 }finally{
  db.close();
  if(staging)fs.rmSync(staging,{recursive:true,force:true});
 }
}
function main([operation,source,destination,id,...rest]){
 if(operation==='verify'&&source&&destination&&!id&&rest.length===0)return inspectFile(source,destination);
 if(!['backup','restore'].includes(operation)||!source||!destination||!id||rest.length)throw Error('用法：node backup.cjs backup 源库 新快照 工作区；verify 快照 工作区；restore 快照 恢复目录 工作区');
 checkId(id);
 if(operation==='backup')return snapshot(source,destination,id);
 const info=fs.lstatSync(destination);
 if(!info.isDirectory())throw Error('请先创建独立的恢复目录，不能使用符号链接');
 return snapshot(source,path.join(destination,id===LEGACY?'erp.sqlite':id+'.sqlite'),id);
}
if(require.main===module){
 process.umask(0o077);
 try{console.log(JSON.stringify({ok:true,...main(process.argv.slice(2))}));}
 catch(err){console.error('未完成：'+err.message);process.exitCode=1;}
}
