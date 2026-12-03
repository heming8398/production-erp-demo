'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const {spawnSync}=require('node:child_process');
const {once}=require('node:events');
const {createApi}=require('./server.cjs');
const {DatabaseSync}=require('node:sqlite');

const root=fs.mkdtempSync(path.join(os.tmpdir(),'erp-restore-'));
const live=path.join(root,'live');
const restored=path.join(root,'staged');
const snap=path.join(root,'a-snapshot.sqlite');
const a='synthetic-only-A-'+ 'a'.repeat(32),b='synthetic-only-B-'+ 'b'.repeat(32);
const workspaces={a:{tokens:{admin:a}},b:{tokens:{admin:b}}};
const servers=new Set();
async function serve(opts){
 const s=createApi(opts);servers.add(s);await once(s.listen(0,'127.0.0.1'),'listening');
 return async(route,token,body)=>{
  const r=await fetch('http://127.0.0.1:'+s.address().port+route,{
   method:body?'POST':'GET',headers:{authorization:'Bearer '+token,'content-type':'application/json'},body:body?JSON.stringify(body):undefined,
  });
  assert.equal(r.status,200);
  return r.json();
 };
}
function cli(...args){return spawnSync(process.execPath,[path.join(__dirname,'backup.cjs'),...args],{encoding:'utf8'});}
function run(...args){const r=cli(...args);assert.equal(r.status,0,r.stderr);return JSON.parse(r.stdout);}
function fails(re,...args){const r=cli(...args);assert.equal(r.status,1,r.stdout);assert.match(r.stderr,re);}
function order(req,token,version,no){
 return req('/actions',token,{version,action:{id:no,kind:'order',no,sku:'样品款 A',factory:'假数据测试',due:'2026-12-31',qty:3}});
}
const has=(state,no)=>state.state.orders.some(x=>x.no===no);
(async()=>{
 try {
  fs.mkdirSync(restored);
  const req=await serve({workspaces,workspaceDir:live});
  const A=path.join(live,'a.sqlite'),B=path.join(live,'b.sqlite');
  await order(req,a,0,'SAVED-A-1');await order(req,b,0,'LIVE-B-1');
  assert.ok(fs.statSync(A+'-wal').size>0);
  assert.equal(run('backup',A,snap,'a').version,1);
  assert.equal(run('verify',snap,'a').auditEntries,1);
  await order(req,a,1,'LATER-A-2');await order(req,b,1,'LATER-B-2');
  fails(/不匹配/,'restore',snap,restored,'b');
  assert.equal(fs.existsSync(path.join(restored,'b.sqlite')),false);
  fails(/不匹配/,'restore',snap,restored,'--legacy');
  fails(/拒绝覆盖/,'backup',A,snap,'a');
  fails(/拒绝覆盖/,'restore',snap,live,'a');
  const bad=path.join(root,'bad.sqlite');fs.writeFileSync(bad,'not a database');
  fails(/未完成/,'restore',bad,restored,'a');
  assert.equal(fs.existsSync(path.join(restored,'a.sqlite')),false);
  const inconsistent=path.join(root,'inconsistent.sqlite');fs.copyFileSync(snap,inconsistent);
  const tampered=new DatabaseSync(inconsistent);tampered.exec('DELETE FROM audit');tampered.close();
  fails(/不一致/,'verify',inconsistent,'a');
  assert.equal(run('restore',snap,restored,'a').version,1);
  assert.equal(run('backup',B,path.join(restored,'b.sqlite'),'b').version,2);
  const staged=await serve({workspaces,workspaceDir:restored});
  const restoredA=await staged('/state',a),restoredB=await staged('/state',b);
  assert.equal(restoredA.version,1);assert.equal(restoredB.version,2);
  assert.ok(has(restoredA,'SAVED-A-1'));assert.equal(has(restoredA,'LATER-A-2'),false);
  assert.ok(has(restoredB,'LATER-B-2'));assert.equal(has(restoredB,'SAVED-A-1'),false);
  assert.equal((await staged('/audit',a)).entries[0].id,'SAVED-A-1');
  assert.ok(has(await req('/state',a),'LATER-A-2'));assert.ok(has(await req('/state',b),'LATER-B-2'));
  fails(/拒绝覆盖/,'restore',snap,restored,'a');
  const legacy=path.join(root,'legacy.sqlite'), legacySnap=path.join(root,'legacy-copy.sqlite');
  const legacyReq=await serve({database:legacy,tokens:{admin:a}});
  await order(legacyReq,a,0,'LEGACY-1');assert.equal(run('backup',legacy,legacySnap,'--legacy').version,1);
  const legacyTarget=path.join(root,'legacy-staged');fs.mkdirSync(legacyTarget);
  run('restore',legacySnap,legacyTarget,'--legacy');
  const legacyRestored=await serve({database:path.join(legacyTarget,'erp.sqlite'),tokens:{admin:a}});
  assert.ok(has(await legacyRestored('/state',a),'LEGACY-1'));
  console.log('PASS live WAL snapshot, staged dual-workspace restore, preserved audit, legacy restore, wrong identity, corruption and overwrite rejection');
 }finally{
  await Promise.all([...servers].map(s=>new Promise(resolve=>s.close(resolve))));
  fs.rmSync(root,{recursive:true,force:true});
 }
})().catch(err=>{console.error(err);process.exitCode=1;});
