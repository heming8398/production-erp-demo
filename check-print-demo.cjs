'use strict';
const assert=require('node:assert/strict');
const {once}=require('node:events');
const {createApi}=require('./server.cjs');
const users=Object.fromEntries([['manager','admin'],['warehouse-1','warehouse'],['printer-1','printoperator'],['printer-2','printoperator'],['observer','reader']].map(([id,role])=>[id,{role,token:'local-stub-'+id+'-'.repeat(24)}]));
(async()=>{
 const srv=createApi({users});await once(srv.listen(0,'127.0.0.1'),'listening');
 const root='http://127.0.0.1:'+srv.address().port;
 const req=async(path,user,data)=>{
  const r=await fetch(root+path,{method:data?'POST':'GET',headers:{authorization:'Bearer '+users[user].token,'content-type':'application/json'},body:data?JSON.stringify(data):undefined});
  return [r.status,await r.json()];
 };
 let version=0;
 const wh='warehouse-1',w='printer-1',admin='manager';
 const send=(user,action)=>req('/actions',user,{version,action});
 const ok=async(user,action)=>{const r=await send(user,action);assert.equal(r[0],200,JSON.stringify(r));version=r[1].version;};
 const bad=async(code,user,action)=>{const r=await send(user,action);assert.equal(r[0],code,JSON.stringify(r));return r[1];};
 const A=(id,kind,extra={})=>({id,kind,...extra});
 const receipt='RK-print-draft';
 const job='PQ-enqueue';
 try {
  await ok(wh,A('print-draft','draft',{no:'DEMO-1001',warehouse:'试验仓',qty:2}));
  await bad(422,wh,A('bad-enqueue','pqEnqueue',{ref:receipt,qty:1}));
  await ok(wh,A('print-submit','submit',{ref:receipt}));
  await ok(wh,A('print-review-1','review',{ref:receipt,qty:1}));
  await bad(403,w,A('wrong-enqueue','pqEnqueue',{ref:receipt,qty:1}));
  await bad(422,wh,A('bad-copies','pqEnqueue',{ref:receipt,qty:6}));
  const enqueue=A('enqueue','pqEnqueue',{ref:receipt,qty:2});
  await ok(wh,enqueue);assert.equal((await send(wh,enqueue))[1].duplicate,true);
  await bad(422,wh,A('open-duplicate','pqEnqueue',{ref:receipt,qty:1}));
  await ok(wh,A('print-review-2','review',{ref:receipt,qty:1}));
  await bad(403,wh,A('wrong-claim','pqClaim',{ref:job}));
  await bad(403,'observer',A('observer-retry','pqRetry',{ref:job}));
  const claims=await Promise.all([send(w,A('claim-1','pqClaim',{ref:job})),send('printer-2',A('claim-2','pqClaim',{ref:job}))]);
  assert.deepEqual(claims.map(x=>x[0]).sort(),[200,409]);version++;
  await bad(422,wh,A('running-cancel','pqCancel',{ref:job,note:'测试'}));
  await bad(422,w,A('blank-fail','pqFinish',{ref:job,decision:'模拟失败'}));
  await ok(w,A('record-fail','pqFinish',{ref:job,decision:'模拟失败',note:'模拟纸尽'}));
  await ok(wh,A('retry','pqRetry',{ref:job}));
  await ok(w,A('take-again','pqClaim',{ref:job}));
  await ok(w,A('record-ok','pqFinish',{ref:job,decision:'模拟成功'}));
  await bad(422,wh,A('retry-done','pqRetry',{ref:job}));
  const d=(await req('/state','observer'))[1].state;
  assert.equal(d.receipts[0].posted,2);
  assert.equal(d.printDemo[0].doc.posted,1);
  assert.equal(d.printDemo[0].status,'completed');
  assert.equal(d.printDemo[0].attempts,2);
  assert.equal(d.printDemo[0].history[2].note,'模拟纸尽');
  assert.equal(d.moves.reduce((n,m)=>n+m.qty,0),2);
  await ok(wh,A('second-job','pqEnqueue',{ref:receipt,qty:1}));
  for(let i=0;i<3;i++){
   if(i)await ok(wh,A('again-'+i,'pqRetry',{ref:'PQ-second-job'}));
   await ok(w,A('take-'+i,'pqClaim',{ref:'PQ-second-job'}));
   await ok(w,A('fail-'+i,'pqFinish',{ref:'PQ-second-job',decision:'模拟失败',note:'演示持续缺纸'}));
  }
  await bad(422,wh,A('retry-over','pqRetry',{ref:'PQ-second-job'}));
  await ok(wh,A('close','pqCancel',{ref:'PQ-second-job',note:'取消模拟'}));
  await ok(wh,A('third-job','pqEnqueue',{ref:receipt,qty:1}));
  await ok(wh,A('revoke-source','revoke',{ref:receipt,note:'撤销虚构入库'}));
  assert.match((await bad(422,w,A('stale-claim','pqClaim',{ref:'PQ-third-job'}))).error,/已撤销/);
  const logs=(await req('/audit',admin))[1].entries;
  assert.equal(logs.find(x=>x.id==='record-ok').actor,'printer-1');
  assert.equal(logs.find(x=>x.id==='retry').actor,wh);
  console.log('PASS simulated print queue, worker authorization, snapshot, concurrent claim, failure/retry, retry cap, source revocation and audit');
 }finally{await new Promise(resolve=>srv.close(resolve));}
})().catch(err=>{console.error(err);process.exitCode=1;});
