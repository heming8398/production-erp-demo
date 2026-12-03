'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const {spawn}=require('node:child_process');
const {once}=require('node:events');
const readline=require('node:readline');
const base=fs.mkdtempSync(path.join(os.tmpdir(),'erp-demo-check-'));
let child;
async function launch(){
 child=spawn(process.execPath,[path.join(__dirname,'run-demo.cjs'),'--json'],{cwd:base,env:{...process.env,TMPDIR:base,TMP:base,TEMP:base,ERP_DB:path.join(base,'should-not-exist.sqlite'),ERP_WORKSPACES_JSON:'ignored-demo-mode',PORT:'not-a-port'},stdio:['ignore','pipe','pipe']});
 const rl=readline.createInterface({input:child.stdout});
 let stderr='';child.stderr.on('data',s=>stderr+=s);
 const timer=AbortSignal.timeout(10000);
 const info=await new Promise((resolve,reject)=>{
  rl.once('line',line=>{try{resolve(JSON.parse(line));}catch(err){reject(err);}});
  child.once('error',reject);
  child.once('exit',code=>reject(Error('Demo stopped before readiness: '+code+' '+stderr)));
  timer.addEventListener('abort',()=>reject(Error('Demo startup timed out')));
 });
 const request=async(route,token,body)=>{
  const headers=token?{authorization:'Bearer '+token}:{};
  if(body)headers['content-type']='application/json';
  const r=await fetch(info.url+route,{headers,method:body?'POST':'GET',body:body?JSON.stringify(body):undefined,signal:AbortSignal.timeout(5000)});
  return [r.status,await ((r.headers.get('content-type')||'').startsWith('text/html')?r.text():r.json())];
 };
 return {info,request};
}
async function stop(){
 if(!child)return;
 const p=child;child=null;
 if(p.exitCode!==null||p.signalCode!==null)return;
 const result=once(p,'exit');
 p.kill('SIGTERM');
 assert.equal((await result)[0],0);
}
(async()=>{
 try{
  const {info,request}=await launch();
  assert.match(info.url,/^http:\/\/127\.0\.0\.1:\d+$/);
  const {alpha,beta}=info.workspaces;
  const all=Object.values(info.workspaces).flatMap(w=>[w.exportToken,...Object.values(w.accounts).map(x=>x.token)]);
  assert.equal(new Set(all).size,8);assert.ok(all.every(t=>/^[A-Za-z0-9_-]{32}$/.test(t)));
  assert.deepEqual((await request('/session',alpha.accounts['alpha-warehouse'].token))[1],{role:'warehouse',workspace:'alpha',actor:'alpha-warehouse'});
  const aExp=alpha.exportToken,bExp=beta.exportToken;
  const [ok,html]=await request('/');assert.equal(ok,200);assert.match(html,/content="server"/);assert.ok(!html.includes(aExp));
  const endpoint='/integrations/v1/receipts';
  assert.deepEqual((await request(endpoint,aExp))[1].items.map(x=>[x.receiptId,x.approvedQuantity]),[[alpha.receipt,4]]);
  assert.deepEqual((await request(endpoint,bExp))[1].items.map(x=>[x.receiptId,x.approvedQuantity]),[[beta.receipt,2]]);
  const changed=await request('/actions',alpha.accounts['alpha-warehouse'].token,{version:7,action:{id:'queued-by-test',kind:'pqEnqueue',ref:alpha.receipt,qty:1}});
  assert.equal(changed[0],200);
  const state=(await request('/state',alpha.accounts['alpha-admin'].token))[1].state;
  assert.equal(state.printDemo[0].status,'queued');
  assert.ok(!fs.existsSync(path.join(base,'should-not-exist.sqlite')));
  await stop();
  assert.deepEqual(fs.readdirSync(base),[]);
  const again=await launch();
  assert.notEqual(again.info.workspaces.alpha.exportToken,aExp);
  assert.equal((await again.request(endpoint,aExp))[0],401);
  const fresh=(await again.request('/state',again.info.workspaces.alpha.accounts['alpha-admin'].token))[1].state;
  assert.equal((fresh.printDemo||[]).length,0);
  await stop();
  assert.deepEqual(fs.readdirSync(base),[]);
  console.log('PASS one-command startup, temporary random accounts, preloaded isolation, ready-to-queue document, independent API and repeatable cleanup');
 }finally{
  await stop();
  fs.rmSync(base,{recursive:true,force:true});
 }
})().catch(err=>{console.error(err);process.exitCode=1;});
