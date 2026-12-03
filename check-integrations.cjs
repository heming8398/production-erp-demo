'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const {once}=require('node:events');
const {execFile}=require('node:child_process');
const {promisify}=require('node:util');
const {createApi}=require('./server.cjs');
const scratch=fs.mkdtempSync(path.join(os.tmpdir(),'erp-integrations-'));
const secret=id=>'local-demo-'+id+'-'.repeat(24);
const workspaces=Object.fromEntries(['a','b','c'].map(id=>[id,{tokens:{admin:secret(id)},exportToken:secret('out-'+id),...(id==='c'?{}:{exportScopes:['receipts']})}]));
const route='/integrations/v1/receipts';
(async()=>{
 let server;
 try{
  assert.throws(()=>createApi({tokens:{admin:secret('invalid')},exportScopes:['receipts']}),/require a separate/);
  assert.throws(()=>createApi({tokens:{admin:secret('invalid')},exportToken:secret('bad'),exportScopes:['all']}),/Export scopes/);
  server=createApi({workspaces,workspaceDir:scratch});
  await once(server.listen(0,'127.0.0.1'),'listening');
  const base='http://127.0.0.1:'+server.address().port;
  const call=async(url,token,data,method)=>{
   const r=await fetch(base+url,{method:method||(data?'POST':'GET'),headers:token?{authorization:'Bearer '+token,'content-type':'application/json'}:{},body:data?JSON.stringify(data):undefined});
   return [r.status,await r.json()];
  };
  const versions={a:0,b:0};
  async function op(id,action){
   const [code,r]=await call('/actions',secret(id),{version:versions[id],action});
   assert.equal(code,200,JSON.stringify(r));versions[id]=r.version;
  }
  async function receipt(id,no,posted,qty=2){
   const ref='RK-'+no;
   await op(id,{id:no,kind:'draft',no:'DEMO-1001',warehouse:'不输出的试验仓',qty});
   if(!posted)return;
   await op(id,{id:no+'-s',kind:'submit',ref});
   await op(id,{id:no+'-r',kind:'review',ref,qty:posted});
  }
  await receipt('a','A-partial',1);await receipt('a','A-full',2);await receipt('a','A-draft',0);await receipt('b','B-only',2);
  const a=secret('out-a'),b=secret('out-b'),c=secret('out-c');
  assert.equal((await call(route))[0],401);
  assert.equal((await call(route,secret('a')))[0],401);
  assert.equal((await call(route,c))[0],403);
  assert.equal((await call('/integrations/v1/summary',c))[0],200);
  assert.equal((await call('/integrations/v1/summary',a))[0],403);
  assert.equal((await call('/state',a))[0],401);
  assert.equal((await call('/audit',a))[0],401);
  assert.equal((await call('/actions',a,{version:0,action:{}}))[0],401);
  assert.equal((await call(route,a,undefined,'POST'))[0],405);
  for(const query of ['?limit=0','?limit=101','?limit=1&limit=2','?workspace=b','?cursor=bad'])assert.equal((await call(route+query,a))[0],400);
  const [ok,first]=await call(route+'?limit=1',a);assert.equal(ok,200);
  assert.deepEqual(first.items,[{receiptId:'RK-A-partial',productionOrder:'DEMO-1001',itemCode:'样品款 A',approvedQuantity:1,status:'partially_approved'}]);
  assert.ok(first.nextCursor);
  const [nextCode,next]=await call(route+'?limit=1&cursor='+first.nextCursor,a);assert.equal(nextCode,200);
  assert.equal(next.nextCursor,null);assert.equal(next.items[0].receiptId,'RK-A-full');
  assert.equal((await call(route+'?cursor='+first.nextCursor,b))[0],409);
  assert.deepEqual((await call(route,b))[1].items.map(r=>r.receiptId),['RK-B-only']);
  assert.ok(!JSON.stringify(first).includes('试验仓'));
  const client=await promisify(execFile)(process.execPath,[path.join(__dirname,'integration-demo-client.cjs'),base,'1'],{env:{...process.env,ERP_CLIENT_TOKEN:a}});
  assert.deepEqual(JSON.parse(client.stdout).items.map(r=>r.receiptId),['RK-A-partial','RK-A-full']);
  await op('a',{id:'rv','kind':'revoke',ref:'RK-A-full',note:'演示撤销'});
  assert.equal((await call(route+'?cursor='+first.nextCursor,a))[0],409);
  assert.deepEqual((await call(route,a))[1].items.map(r=>r.receiptId),['RK-A-partial']);
  console.log('PASS separate export permissions, scoped receipts, minimal fields, pagination and stale page detection, withdrawal, sample client');
 }finally{
  if(server)await new Promise(resolve=>server.close(resolve));
  fs.rmSync(scratch,{recursive:true,force:true});
 }
})().catch(err=>{console.error(err);process.exitCode=1;});
