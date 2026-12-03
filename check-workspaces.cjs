'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const {once}=require('node:events');
const {createApi}=require('./server.cjs');
const key=(label)=>'local-test-'+label+'-'.repeat(26);
const workspaces={
 factorya:{tokens:{admin:key('a-admin'),warehouse:key('a-warehouse'),reader:key('a-reader')},exportToken:key('a-export')},
 factoryb:{tokens:{admin:key('b-admin'),warehouse:key('b-warehouse')},exportToken:key('b-export')},
};
const options={workspaces,html:fs.readFileSync('生产ERP-独立演示-v15.html','utf8')};
const workspaceDir=fs.mkdtempSync(path.join(os.tmpdir(),'erp-workspaces-'));
const launch=async (config)=>{
 const s=createApi(config);s.listen(0,'127.0.0.1');await once(s,'listening');
 const base='http://127.0.0.1:'+s.address().port;
 return {
  query:async (route,token,body)=>{
   const headers=token?{authorization:'Bearer '+token}:{};
   if(body)headers['content-type']='application/json';
   const r=await fetch(base+route,{method:body?'POST':'GET',headers,body:body?JSON.stringify(body):undefined});
   return [r.status,await ((r.headers.get('content-type')||'').startsWith('text/html')?r.text():r.json())];
  },
  close:()=>new Promise((resolve,reject)=>s.close(e=>e?reject(e):resolve())),
 };
};
(async()=>{
 let live;
 try {
  assert.throws(()=>createApi({workspaces,workspaceDir,tokens:workspaces.factorya.tokens}),/Choose either/);
  assert.throws(()=>createApi({workspaces:{...workspaces,other:{tokens:{admin:workspaces.factorya.tokens.admin}}},workspaceDir}),/distinct token/);
  assert.throws(()=>createApi({workspaces:{'invalid/name':workspaces.factorya},workspaceDir}),/Invalid workspace/);
  live=await launch({...options,workspaceDir});
  const a=workspaces.factorya.tokens.admin,b=workspaces.factoryb.tokens.admin;
  const state=(token)=>live.query('/state',token);
  const send=(token,version,action)=>live.query('/actions',token,{version,action});
  assert.match((await live.query('/'))[1],/content="server"/);
  assert.deepEqual((await live.query('/session',a))[1],{role:'admin',workspace:'factorya'});
  assert.deepEqual((await live.query('/session',b))[1],{role:'admin',workspace:'factoryb'});
  const base=(await state(a))[1].state.orders.length;
  const draft={id:'A-draft',kind:'draft',no:'DEMO-1001',warehouse:'试验仓',qty:1};
  const order={id:'same-op',kind:'order',no:'A-ONLY',sku:'样品款 A',factory:'演示工厂甲',due:'2026-12-10',qty:3};
  assert.equal((await send(a,0,order))[0],200);
  assert.equal((await send(workspaces.factorya.tokens.warehouse,1,draft))[0],200);
  assert.equal((await send(workspaces.factoryb.tokens.warehouse,0,{id:'B-submit',kind:'submit',ref:'RK-A-draft'}))[0],422);
  assert.equal((await state(b))[1].version,0);
  assert.equal((await state(b))[1].state.orders.some(o=>o.no==='A-ONLY'),false);
  assert.equal((await state(b))[1].state.receipts.some(x=>x.id==='RK-A-draft'),false);
  assert.equal((await live.query('/state?workspace=factorya',b))[1].state.orders.some(o=>o.no==='A-ONLY'),false);
  assert.equal((await live.query('/integrations/v1/summary',workspaces.factorya.exportToken))[1].productionOrders,base+1);
  assert.equal((await live.query('/integrations/v1/summary',workspaces.factoryb.exportToken))[1].productionOrders,base);
  assert.equal((await live.query('/state',workspaces.factoryb.exportToken))[0],401);
  assert.equal((await send(a,2,{id:'A-freeze',kind:'sysControl',decision:'冻结',note:'独立盘点'}))[0],200);
  assert.equal((await send(a,3,{...order,id:'A-frozen',no:'A-FROZEN'}))[0],423);
  assert.equal((await send(b,0,{...order,no:'B-ONLY'}))[0],200);
  assert.equal((await state(a))[1].state.orders.some(o=>o.no==='B-ONLY'),false);
  assert.deepEqual((await live.query('/audit',b))[1].entries.map(x=>x.id),['same-op']);
  assert.deepEqual((await live.query('/audit',a))[1].entries.map(x=>x.id),['A-freeze','A-draft','same-op']);
  assert.equal((await live.query('/audit',workspaces.factorya.tokens.reader))[0],403);
  await live.close();live=null;
  assert.ok(fs.statSync(path.join(workspaceDir,'factorya.sqlite')).isFile());
  assert.ok(fs.statSync(path.join(workspaceDir,'factoryb.sqlite')).isFile());
  assert.throws(()=>createApi({database:path.join(workspaceDir,'factorya.sqlite'),tokens:workspaces.factorya.tokens}),/identity/);
  fs.copyFileSync(path.join(workspaceDir,'factorya.sqlite'),path.join(workspaceDir,'other.sqlite'));
  assert.throws(()=>createApi({workspaces:{other:workspaces.factoryb},workspaceDir}),/identity/);
  live=await launch({...options,workspaceDir});
  assert.equal((await state(a))[1].version,3);
  assert.equal((await state(b))[1].version,1);
  assert.equal((await state(a))[1].state.management.control.frozen,true);
  assert.equal((await state(b))[1].state.orders.some(o=>o.no==='B-ONLY'),true);
  console.log('PASS separate SQLite files, session, reads, references, audit, role permissions, exports, freeze and persistence after restart');
 }finally{
  if(live)await live.close();
  fs.rmSync(workspaceDir,{recursive:true,force:true});
 }
})().catch(err=>{console.error(err);process.exitCode=1;});
