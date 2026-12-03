'use strict';
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const {once}=require('node:events');
const assert=require('node:assert/strict');
const {DatabaseSync}=require('node:sqlite');
const {createApi}=require('./server.cjs');
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'erp-accounts-'));
const database=path.join(dir,'legacy.sqlite');
const testKey=n=>'local-test-'+n+'-'.repeat(35);
const token=testKey('admin'),left=testKey('left'),right=testKey('right'),reader=testKey('reader');
let server;
async function start(opts){
 server=createApi(opts.workspaces?opts:{database,...opts});
 await once(server.listen(0,'127.0.0.1'),'listening');
 return async(route,token,body)=>{
  const r=await fetch('http://127.0.0.1:'+server.address().port+route,{method:body?'POST':'GET',headers:{authorization:'Bearer '+token,'content-type':'application/json'},body:body?JSON.stringify(body):undefined});
  return [r.status,await r.json()];
 };
}
async function stop(){
 if(server){await new Promise((resolve,reject)=>server.close(e=>e?reject(e):resolve()));server=null;}
}
const users={'supervisor':{role:'admin',token},'planner-a':{role:'planner',token:left},'planner-b':{role:'planner',token:right},'observer':{role:'reader',token:reader}};
const change=(id,sku='样品款 A')=>({kind:'order',id,no:id,sku,factory:'演示',due:'2026-12-31',qty:4});
(async()=>{
 try {
  let req=await start({tokens:{admin:token}});
  assert.equal((await req('/actions',token,{version:0,action:change('legacy-order')}))[0],200);
  await stop();
  const preMigration=new DatabaseSync(database);
  preMigration.exec('ALTER TABLE audit DROP COLUMN actor');preMigration.close();
  req=await start({users});
  assert.deepEqual((await req('/session',left))[1],{role:'planner',workspace:'default',actor:'planner-a'});
  const submit=(t,v,action)=>req('/actions',t,{version:v,action});
  const first=change('named-a');
  assert.equal((await submit(left,1,first))[0],200);
  assert.equal((await submit(left,1,first))[1].duplicate,true);
  assert.equal((await submit(right,2,first))[0],409);
  assert.equal((await submit(right,2,change('named-b')))[0],200);
  assert.equal((await submit(reader,3,change('observer-denied')))[0],403);
  assert.equal((await req('/audit',left))[0],403);
  assert.equal((await req('/audit',reader))[0],403);
  const logs=(await req('/audit',token))[1].entries;
  assert.deepEqual(logs.map(x=>[x.id,x.actor,x.role]),[['named-b','planner-b','planner'],['named-a','planner-a','planner'],['legacy-order',null,'admin']]);
  assert.ok(!JSON.stringify(logs).includes(left));
  await stop();
  const replaced=testKey('replacement');
  const rotated={...users,'planner-a':{role:'planner',token:replaced}};delete rotated['planner-b'];
  req=await start({users:rotated});
  assert.equal((await req('/session',left))[0],401);
  assert.equal((await req('/session',right))[0],401);
  assert.equal((await req('/session',replaced))[1].actor,'planner-a');
  assert.equal((await submit(replaced,3,change('named-a-rotated')))[0],200);
  const next=(await req('/audit',token))[1].entries;
  assert.equal(next[0].actor,'planner-a');assert.equal(next[1].actor,'planner-b');
  await stop();
  assert.throws(()=>createApi({tokens:{admin:token},users}),/either/);
  assert.throws(()=>createApi({users:{...users,'duplicate':{role:'admin',token:left}}}),/distinct token/);
  req=await start({workspaces:{one:{users},two:{users:{supervisor:{role:'admin',token:testKey('other-admin')}}}},workspaceDir:path.join(dir,'companies')});
  assert.equal((await req('/session',left))[1].workspace,'one');
  const other=testKey('other-admin');
  assert.equal((await req('/session',other))[1].workspace,'two');
  assert.equal((await submit(left,0,change('company-one')))[0],200);
  assert.equal((await req('/audit',other))[1].entries.length,0);
  console.log('PASS named account identity, role restrictions, same-role separation, token rotation, revoked accounts, audit migration and company isolation');
 }finally{await stop();fs.rmSync(dir,{recursive:true,force:true});}
})().catch(err=>{console.error(err);process.exitCode=1;});
