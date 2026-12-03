'use strict';
async function main(){
 const [origin='http://127.0.0.1:8787',limit='50',...rest]=process.argv.slice(2);
 if(rest.length||!/^http:\/\/127\.0\.0\.1:[0-9]{1,5}\/?$/.test(origin)||!/^([1-9]|[1-9][0-9]|100)$/.test(limit))throw Error('仅接受本机 127.0.0.1 的 HTTP 测试地址及 1–100 的分页大小');
 const token=process.env.ERP_CLIENT_TOKEN;
 if(!token)throw Error('先设置本机接口口令 ERP_CLIENT_TOKEN');
 const out=[];let cursor=null,version;
 for(let page=0;page<100;page++){
  const u=new URL('/integrations/v1/receipts',origin);
  u.searchParams.set('limit',limit);
  if(cursor)u.searchParams.set('cursor',cursor);
  const response=await fetch(u,{method:'GET',redirect:'error',signal:AbortSignal.timeout(10000),headers:{authorization:'Bearer '+token}});
  if(!response.ok)throw Error(response.status===409?'读取期间数据发生变化，请从头执行':('本机接口未成功（HTTP '+response.status+'）'));
  const d=await response.json();
  if(d.environment!=='demo'||d.schemaVersion!==1||!Number.isSafeInteger(d.dataVersion)||!Array.isArray(d.items)||(d.nextCursor!==null&&!/^[a-f0-9]{32}\.[1-9][0-9]{0,14}$/.test(d.nextCursor??'')))throw Error('接口返回不是预期的演示数据格式');
  if(version!==undefined&&version!==d.dataVersion)throw Error('分页版本不一致，请从头执行');
  version=d.dataVersion;
  out.push(...d.items);cursor=d.nextCursor;
  if(!cursor){console.log(JSON.stringify({dataVersion:version,items:out},null,2));return;}
 }
 throw Error('超过演示客户端的 100 页限制');
}
main().catch(err=>{console.error(err.message);process.exitCode=1;});
