'use strict';
const crypto=require('node:crypto');
const paths=new Map([['/integrations/v1/summary','summary'],['/integrations/v1/receipts','receipts']]);
const nonnegative=x=>typeof x==='string'&&/^(0|[1-9][0-9]{0,14})$/.test(x);
function exportScopes(value){
 if(value===undefined)return new Set(['summary']);
 if(!Array.isArray(value)||value.length<1||value.length>2||value.some(x=>!['summary','receipts'].includes(x))||new Set(value).size!==value.length)throw Error('Export scopes must be a unique list of summary and/or receipts');
 return new Set(value);
}
function receiptPage({url,record,workspace}){
 const params=url.searchParams;
 if([...params].some(([k])=>!['limit','cursor'].includes(k)||params.getAll(k).length!==1))return [400,{error:'仅支持 limit 与 cursor，各出现一次'}];
 const raw=params.get('limit')??'50';
 if(!nonnegative(raw)||Number(raw)<1||Number(raw)>100)return [400,{error:'limit 必须是 1 到 100 的整数'}];
 const limit=Number(raw);
 const tag=crypto.createHash('sha256').update(JSON.stringify([workspace,record.version,record.payload])).digest('hex').slice(0,32);
 const cursor=params.get('cursor');
 let offset=0;
 if(cursor!==null){
  const m=/^([a-f0-9]{32})\.([1-9][0-9]{0,14})$/.exec(cursor);
  if(!m)return [400,{error:'分页标记无效'}];
  if(m[1]!==tag)return [409,{error:'数据有变化，请从第一页重新读取'}];
  offset=Number(m[2]);
 }
 const state=JSON.parse(record.payload);
 const eligible=(state.receipts||[]).filter(d=>['已复核','部分复核'].includes(d.status)&&Number.isSafeInteger(d.posted)&&d.posted>0);
 if(offset>0&&offset>=eligible.length)return [400,{error:'分页位置超出当前记录范围'}];
 const items=eligible.slice(offset,offset+limit).map(d=>({
  receiptId:d.id,
  productionOrder:d.no,
  itemCode:d.sku,
  approvedQuantity:d.posted,
  status:d.status==='已复核'?'approved':'partially_approved',
 }));
 const next=offset+items.length;
 return [200,{environment:'demo',schemaVersion:1,dataVersion:record.version,items,nextCursor:next<eligible.length?tag+'.'+next:null}];
}
module.exports={paths,exportScopes,receiptPage};
