'use strict';
const assert=require('node:assert/strict');
const {once}=require('node:events');
const {createApi}=require('./server.cjs');
const tokens={admin:'A'.repeat(26),planner:'P'.repeat(26),warehouse:'W'.repeat(26),reader:'R'.repeat(26)};
(async()=>{
 const server=createApi({tokens});server.listen(0,'127.0.0.1');await once(server,'listening');
 const u='http://127.0.0.1:'+server.address().port;
 try{
 const req=async(route,role,data)=>{
  const headers=role?{authorization:'Bearer '+tokens[role]}:{};
  if(data)headers['content-type']='application/json';
  const r=await fetch(u+route,{headers,method:data?'POST':'GET',body:data?JSON.stringify(data):undefined});return [r.status,await r.json()];
 };
 assert.equal((await req('/state'))[0],401);
 const base=(await req('/state','reader'))[1];assert.equal(base.version,0);
 const order={id:'t1',kind:'order',no:'T-001',sku:'样品款 A',factory:'演示',due:'2026-12-12',qty:8};
 assert.equal((await req('/actions','warehouse',{version:0,action:order}))[0],403);
 assert.equal((await req('/actions','planner',{version:0,action:order}))[1].version,1);
 assert.equal((await req('/actions','planner',{version:0,action:order}))[1].duplicate,true);
 assert.equal((await req('/actions','planner',{version:1,action:{...order,qty:9}}))[0],409);
 const a={id:'t2',kind:'draft',no:'DEMO-1001',warehouse:'成品仓',qty:1};
 assert.equal((await req('/actions','warehouse',{version:0,action:a}))[0],409);
 assert.equal((await req('/actions','warehouse',{version:1,action:a}))[1].version,2);
 const submit={version:2,action:{id:'t3',kind:'submit',ref:'RK-t2'}};
 assert.equal((await req('/actions','warehouse',submit))[1].version,3);
 const both=await Promise.all([1,2].map(n=>req('/actions','warehouse',{version:3,action:{id:'r'+n,kind:'review',ref:'RK-t2',qty:1}})));
 assert.deepEqual(both.map(x=>x[0]).sort(),[200,409]);
 const s=(await req('/state','reader'))[1];assert.equal(s.state.moves.length,1);assert.equal(s.state.moves[0].qty,1);
 assert.equal((await req('/audit','reader'))[0],403);
 assert.equal((await req('/audit','admin'))[1].entries.length,4);
 console.log('PASS API authorization, atomic versions, replay, conflict, simultaneous review and audit');
 }finally{server.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
