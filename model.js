(() => {
const sample=()=>({orders:[{no:'DEMO-1001',sku:'样品款 A',factory:'演示工厂甲',due:'2026-12-20',planned:120,done:80,good:60,bad:5,stage:'整烫'},{no:'DEMO-1002',sku:'样品款 B',factory:'演示工厂乙',due:'2026-12-25',planned:90,done:0,good:0,bad:0,stage:'待排产'}],inspections:[{no:'DEMO-1001',good:60,bad:5,note:'演示：外观疵点',date:'2026-12-03'}],moves:[],receipts:[],actions:[]});
const stock=(s,no)=>s.moves.filter(x=>x.no===no).reduce((a,x)=>a+x.qty,0);
const integer=(n,min=0)=>String(n).trim()!==''&&Number.isSafeInteger(Number(n))&&Number(n)>=min;
function apply(s,a){
 if(!a.id)throw Error('缺少操作编号');if(s.actions.includes(a.id))return s;
 const next=JSON.parse(JSON.stringify(s));next.receipts ||= [];const doc=next.receipts.find(x=>x.id===a.ref);const order=next.orders.find(x=>x.no===a.no);
 switch(a.kind){
 case 'order':
  if(order||!a.no?.trim()||!a.sku?.trim()||!a.factory?.trim()||!a.due||!integer(a.qty,1))throw Error('请填写唯一单号、款号、加工厂、交期和有效计划数量');
  next.orders.push({no:a.no,sku:a.sku,factory:a.factory,due:a.due,planned:Number(a.qty),done:0,good:0,bad:0,stage:'待排产'});break;
 case 'progress':
  if(!order||!a.stage?.trim()||!integer(a.qty)||Number(a.qty)<order.done||Number(a.qty)>order.planned)throw Error('累计完工数不能减少或超过计划数量');
  order.done=Number(a.qty);order.stage=a.stage;break;
 case 'inspect':
  if(!order||!integer(a.good)||!integer(a.bad)||Number(a.good)+Number(a.bad)<1||order.good+order.bad+Number(a.good)+Number(a.bad)>order.done)throw Error('本次检验数量不能超过未检的完工数');
  if(Number(a.bad)>0&&!a.note?.trim())throw Error('有不合格品时请注明异常');
  order.good+=Number(a.good);order.bad+=Number(a.bad);
  next.inspections.push({id:'QA-'+a.id,no:a.no,good:Number(a.good),bad:Number(a.bad),note:a.note,date:a.date});break;
 case 'draft':
  if(!order||!a.warehouse?.trim()||!integer(a.qty,1))throw Error('请选择生产单、仓库和有效数量');
  next.receipts.push({id:'RK-'+a.id,no:a.no,sku:order.sku,warehouse:a.warehouse,qty:Number(a.qty),posted:0,status:'草稿',date:a.date});break;
 case 'submit':
  if(!doc||doc.status!=='草稿')throw Error('只有草稿可以提交');
  doc.status='待复核';break;
 case 'review':{
  if(!doc||!['待复核','部分复核'].includes(doc.status))throw Error('此状态不能复核');
  const o=next.orders.find(x=>x.no===doc.no);
  if(!integer(a.qty,1)||doc.posted+Number(a.qty)>doc.qty||stock(next,doc.no)+Number(a.qty)>o.good)throw Error('复核数量不能超过单据余量或剩余合格数');
  next.moves.push({id:'RK-'+a.id,ref:doc.id,no:doc.no,sku:doc.sku,warehouse:doc.warehouse,qty:Number(a.qty),date:a.date});
  doc.posted+=Number(a.qty);doc.status=doc.posted===doc.qty?'已复核':'部分复核';break;
 }
 case 'revoke':
  if(!doc||doc.status==='撤销')throw Error('单据已撤销或不存在');
  if(!a.note?.trim())throw Error('请填写撤销理由');
  if(doc.posted&&globalThis.erpLogistics&&globalThis.erpLogistics.batchAvailable(next,doc.no,doc.warehouse)<doc.posted)throw Error('仍有成品出库或库存不足，不能直接撤销此入库');
  if(doc.posted&&globalThis.erpExtra && globalThis.erpExtra.sum(next,'goods',doc.sku,doc.warehouse)<doc.posted)throw Error('库存已被使用，不能直接撤销此入库');
  if(doc.posted)next.moves.push({id:'CX-'+a.id,ref:doc.id,no:doc.no,sku:doc.sku,warehouse:doc.warehouse,qty:-doc.posted,date:a.date});
  doc.status='撤销';doc.reason=a.note;break;
 case 'receive':
  if(!order||!a.warehouse?.trim()||!integer(a.qty,1)||stock(next,a.no)+Number(a.qty)>order.good)throw Error('入库数量不能超过剩余合格数量');
  next.moves.push({id:'RK-'+a.id,no:a.no,sku:order.sku,warehouse:a.warehouse,qty:Number(a.qty),date:a.date});break;
 default:throw Error('不支持此操作');
 }
 next.actions.push(a.id);
 return next;
}
globalThis.erpModel={sample,apply,stock};
})();
