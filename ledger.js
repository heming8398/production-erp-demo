(() => {
const pages={'供应商对账':'vendor','费用结算':'settlement','账户流水':'ledger','费用预支':'advance','费用报销':'expense','员工代付':'staffpaid'};
const kinds=new Set(['finSubmit','finDecision','finSettle','finReverse','finAdvance','finExpense','finStaffPaid','finRefund']);
const E=globalThis.erpExtra, L=globalThis.erpLinks;
const db=s=>s.financeLedger||{documents:[],entries:[],history:[]};
const required=x=>typeof x==='string'&&x.trim()!=='';
const positive=x=>/^\d+$/.test(String(x??''))&&Number.isSafeInteger(Number(x))&&Number(x)>0&&Number(x)<=1000000000;
const all=(s)=>[...L.store(s).reconcile.map(x=>({id:x.id,type:'vendor',party:x.supplier,no:x.no,amount:x.cents,source:x.ref,state:'草稿'})),...db(s).documents];
const carry=(s,d)=>db(s).history.filter(x=>x.ref===d.id&&['提交','批准','退回'].includes(x.action)).at(-1)?.action;
const state=(s,d)=>({'提交':'待审批','批准':'已批准','退回':'退回'}[carry(s,d)]||'草稿');
const entries=(s,type,id)=>db(s).entries.filter(x=>x.type===type&&x.ref===id).reduce((n,x)=>n+x.cents,0);
const total=(s,id)=>entries(s,'现金核销',id);
const offset=(s,d)=>d.advance?entries(s,'预支抵扣',d.id):0;
function remaining(s,id){
 const d=all(s).find(x=>x.id===id);
 if(!d||d.type!=='advance')return 0;
 return total(s,id)-entries(s,'预支退回',id)-db(s).entries.filter(x=>x.type==='预支抵扣'&&x.advance===id).reduce((n,x)=>n+x.cents,0);
}
function budget(s,d){
 return d.amount-total(s,d.id)-offset(s,d);
}
function status(s,d){
 const a=state(s,d);if(a!=='已批准')return a;
 if(d.type==='advance')return total(s,d.id)===0?'待登记预支':remaining(s,d.id)===0?'已结清':budget(s,d)===0?'已预支':'部分预支';
 return budget(s,d)===0?'已核销':total(s,d.id)>0||offset(s,d)>0?'部分核销':'待核销';
}
function apply(s,a){
 if(!a.id||!kinds.has(a.kind))throw Error('缺少操作编号或未知财务动作');
 if(s.actions.includes(a.id))return s;
 const next=JSON.parse(JSON.stringify(s));next.financeLedger=db(next);const f=next.financeLedger;
 const d=all(next).find(x=>x.id===a.ref);
 const record={id:'FIN-'+a.id,date:a.date,note:a.note||''};
 const log=(action,ref)=>f.history.push({...record,action,ref});
 const post=(type,ref,cents,more={})=>f.entries.push({...record,id:record.id+':'+type,type,ref,cents,...more});
 switch(a.kind){
 case 'finAdvance':
 case 'finExpense':
 case 'finStaffPaid':{
  const type={finAdvance:'advance',finExpense:'expense',finStaffPaid:'staffpaid'}[a.kind];
  if(!required(a.party)||!positive(a.cents)||!required(a.memo)||!required(a.proof))throw Error('填写虚构经办人、金额、用途与凭证编号');
  if(f.documents.some(x=>x.proof===a.proof&&(type==='advance'?x.type==='advance':x.type!=='advance')))throw Error('同类别凭证编号已使用');
  let advance='';
  if(type==='expense'&&a.ref){
   if(!d||d.type!=='advance'||d.party!==a.party||state(next,d)!=='已批准'||total(next,d.id)<=0)throw Error('只能关联同一经办人已登记的预支单');
   advance=d.id;
  }
  f.documents.push({...record,type,party:a.party,amount:Number(a.cents),memo:a.memo,proof:a.proof,advance});log('草稿',record.id);break;
 }
 case 'finSubmit':
  if(!d||!['草稿','退回'].includes(state(next,d))||(state(next,d)==='退回'&&!required(a.note)))throw Error('仅草稿或退回单可提交；退回后须注明原因');
  log('提交',d.id);break;
 case 'finDecision':{
  if(!d||state(next,d)!=='待审批'||!['批准','退回'].includes(a.decision)||(a.decision==='退回'&&!required(a.note)))throw Error('仅待审批单可处理，退回须说明理由');
  if(a.decision==='批准'&&d.advance){
   const available=remaining(next,d.advance);
   if(available<0)throw Error('关联预支余额异常');
   const applied=Math.min(available,d.amount);
   if(applied>0)post('预支抵扣',d.id,applied,{advance:d.advance});
  }
  log(a.decision,d.id);break;
 }
 case 'finSettle':{
  if(!d||state(next,d)!=='已批准'||!positive(a.cents)||Number(a.cents)>budget(next,d)||!required(a.proof))throw Error('仅已批准单据可核销，金额不得超过余额，必须填写虚构凭证号');
  if(f.entries.some(x=>x.type==='现金核销'&&!x.reverses&&x.proof===a.proof))throw Error('此凭证已用于核销');
  post('现金核销',d.id,Number(a.cents),{proof:a.proof});log('模拟核销',d.id);break;
 }
 case 'finRefund':
  if(!d||d.type!=='advance'||state(next,d)!=='已批准'||!positive(a.cents)||Number(a.cents)>remaining(next,d.id)||!required(a.proof))throw Error('归还额不得超过剩余预支，且须填写虚构凭证号');
  if(f.entries.some(x=>x.type==='预支退回'&&!x.reverses&&x.proof===a.proof))throw Error('此归还凭证已使用');
  post('预支退回',d.id,Number(a.cents),{proof:a.proof});log('预支退回',d.id);break;
 case 'finReverse':{
  const t=f.entries.find(x=>x.id===a.ref);
  if(!t||t.reverses||!['现金核销','预支退回'].includes(t.type)||f.entries.some(x=>x.reverses===t.id)||!required(a.note))throw Error('仅可冲销未冲销的原核销或归还记录，并填写原因');
  const r=all(next).find(x=>x.id===t.ref);
  if(!r)throw Error('找不到来源单据');
  if(t.type==='现金核销'&&r.type==='advance'&&remaining(next,r.id)<t.cents)throw Error('此预支已用于抵扣或归还，不能直接冲销该笔');
  post(t.type,r.id,-t.cents,{reverses:t.id,proof:t.proof});log('冲销',r.id);break;
 }
 }
 next.actions.push(a.id);return next;
}
globalThis.erpLedger={pages,kinds,db,all,state,status,remaining,budget,total,offset,apply};
})();
