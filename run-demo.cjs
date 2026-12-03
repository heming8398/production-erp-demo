'use strict';
const crypto=require('node:crypto');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const {execFileSync}=require('node:child_process');
const {once}=require('node:events');

function freshToken(){return crypto.randomBytes(24).toString('base64url');}
function workspace(id){
 const users=Object.fromEntries([['admin','管理员','admin'],['warehouse','仓库','warehouse'],['operator','虚拟打印操作员','printoperator']].map(([name,label,role])=>[id+'-'+name,{label,role,token:freshToken()}]));
 const exportToken=freshToken();
 return {users,exportToken,server:{users:Object.fromEntries(Object.entries(users).map(([name,{role,token}])=>[name,{role,token}])),exportToken,exportScopes:['summary','receipts']}};
}
async function seed(origin,id,tenant){
 const no='TRIAL-'+id.toUpperCase()+'-01',factory=id==='alpha'?'虚构甲公司':'虚构乙公司',qty=id==='alpha'?4:2;
 const warehouse='试验仓',sku=id==='alpha'?'样品款 A':'样品款 B';
 const receipt='RK-'+id+'-demo-draft';
 const due=new Date(Date.now()+14*86400000).toISOString().slice(0,10);
 const rows=[
  [tenant.users[id+'-admin'].token,{id:id+'-demo-config',kind:'sysConfig',name:factory,memo:'试玩单据，请勿用于实际业务'}],
  [tenant.users[id+'-admin'].token,{id:id+'-demo-order',kind:'order',no,sku,factory,due,qty}],
  [tenant.users[id+'-admin'].token,{id:id+'-demo-progress',kind:'progress',no,stage:'完工',qty}],
  [tenant.users[id+'-admin'].token,{id:id+'-demo-inspect',kind:'inspect',no,good:qty,bad:0}],
  [tenant.users[id+'-warehouse'].token,{id:id+'-demo-draft',kind:'draft',warehouse,no,qty}],
  [tenant.users[id+'-warehouse'].token,{id:id+'-demo-submit',kind:'submit',ref:receipt}],
  [tenant.users[id+'-warehouse'].token,{id:id+'-demo-review',kind:'review',ref:receipt,qty}],
 ];
 let version=0;
 for(const [token,action] of rows){
  const r=await fetch(origin+'/actions',{method:'POST',redirect:'error',signal:AbortSignal.timeout(10000),headers:{'content-type':'application/json',authorization:'Bearer '+token},body:JSON.stringify({version,action})});
  if(!r.ok)throw Error('初始化试玩数据失败：'+action.kind+'（HTTP '+r.status+'）');
  version=(await r.json()).version;
 }
 return {factory,productionOrder:no,receipt,approvedQuantity:qty};
}
async function main(args){
 if(args.length>1||(args.length&&args[0]!=='--json'))throw Error('用法：node run-demo.cjs [--json]');
 if(Number(process.versions.node.split('.')[0])<24)throw Error('请用 Node.js 24 或更新版本运行试玩包');
 process.umask(0o077);
 const built=path.join(__dirname,'生产ERP-独立演示-v15.html');
 if(!fs.existsSync(built))execFileSync(process.execPath,[path.join(__dirname,'build.cjs')],{cwd:__dirname,stdio:'inherit'});
 const html=fs.readFileSync(built,'utf8');
 const {createApi}=require('./server.cjs');
 const home=fs.mkdtempSync(path.join(os.tmpdir(),'erp-v15-demo-'));
 const tenants=Object.fromEntries(['alpha','beta'].map(id=>[id,workspace(id)]));
 let srv, stopping=false;
 const finish=async()=>{
  if(stopping)return;
  stopping=true;
  if(srv?.listening)await new Promise((resolve,reject)=>srv.close(e=>e?reject(e):resolve()));
  fs.rmSync(home,{recursive:true,force:true});
 };
 const stop=()=>finish().catch(e=>{console.error('试玩关闭失败：'+e.message);process.exitCode=1;});
 process.once('SIGINT',stop);process.once('SIGTERM',stop);
 try{
  srv=createApi({workspaces:Object.fromEntries(Object.entries(tenants).map(([id,t])=>[id,t.server])),workspaceDir:home,html});
  await once(srv.listen(0,'127.0.0.1'),'listening');
  const url='http://127.0.0.1:'+srv.address().port;
  const ready={url,workspaces:{}};
  for(const [id,t] of Object.entries(tenants)){
   const z=await seed(url,id,t);
   ready.workspaces[id]={...z,accounts:t.users,exportToken:t.exportToken};
  }
  if(stopping)return;
  if(args[0]==='--json')console.log(JSON.stringify(ready));
  else {
   console.log('\n生产 ERP v15 · 本机试玩\n浏览器打开 '+url+'\n');
   for(const x of Object.values(ready.workspaces)){
    console.log(x.factory+' | 入库单 '+x.receipt+'（'+x.approvedQuantity+' 件已复核）');
    for(const u of Object.values(x.accounts))console.log('  '+u.label+'测试口令：'+u.token);
    console.log('  只读接口测试口令：'+x.exportToken+'\n');
   }
   console.log('第一次建议用甲公司管理员口令，进入「基础设置 → 单据云打印」试用。');
   console.log('所有口令仅用于这次试玩。Ctrl+C 退出后清除临时库，下次重新初始化。');
  }
 }catch(err){if(!stopping){await finish();throw err;}}
}
main(process.argv.slice(2)).catch(err=>{console.error(err.message);process.exitCode=1;});
