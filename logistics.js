(() => {
const pages={'生产请求单':'request','生产出库':'ship','出库退货':'return','次品返厂':'defect','物料发货':'notice','物料发料':'issue','物料回料':'recall','同款色码汇总':'variants','逾期未出统计':'lateship','逾期入库统计':'latein','出货分析报表':'analysis','生产监控大屏':'dashboard','生产采购报表':'prodpo'};
const kinds=new Set(['lgRequest','lgConvert','lgShip','lgReturn','lgDefect','lgNotice','lgConfirm','lgIssue','lgRecall']);
const M=globalThis.erpModel,E=globalThis.erpExtra,F=globalThis.erpFloor;
const store=s=>s.logistics||{requests:[],shipments:[],returns:[],defects:[],notices:[],issues:[],recalls:[]};
const str=x=>typeof x==='string'&&x.trim().length>0;
const int=(x,min=1)=>/^\d+$/.test(String(x??''))&&Number.isSafeInteger(Number(x))&&Number(x)>=min&&Number(x)<=1e8;
const sum=(xs,k)=>xs.reduce((t,x)=>t+(x[k]||0),0);
const iso=x=>{if(!/^\d{4}-\d{2}-\d{2}$/.test(x||''))return false;const d=new Date(x+'T00:00:00Z');return Number.isFinite(+d)&&d.toISOString().slice(0,10)===x;};
const warehouse=(s,w)=>E.master(s,'warehouse',w)||s.moves.some(x=>x.warehouse===w);
const shipped=(s,no,w)=>{
 const d=store(s),xs=d.shipments.filter(x=>x.no===no&&(!w||x.warehouse===w)),ids=new Set(xs.map(x=>x.id));
 return sum(xs,'qty')-sum(d.returns.filter(x=>ids.has(x.ref)),'good');
};
const batchAvailable=(s,no,w)=>{
 const o=s.orders.find(x=>x.no===no);
 return o?Math.max(0,Math.min(sum(s.moves.filter(x=>x.no===no&&x.warehouse===w),'qty')-shipped(s,no,w),E.sum(s,'goods',o.sku,w))):0;
};
function apply(s,a){
 if(!a.id||!kinds.has(a.kind))throw Error('缺少单据操作编号');
 if(s.actions.includes(a.id))return s;
 let next=JSON.parse(JSON.stringify(s));next.ext=E.cfg(next);next.logistics=store(next);
 const d=next.logistics;
 const c={id:'LG-'+a.id,date:a.date,note:a.note||''};
 const qty=Number(a.qty);
 const move=(type,kind,sku,w,n)=>next.ext.ledger.push({id:c.id,type,kind,sku,warehouse:w,qty:n,date:a.date});
 switch(a.kind){
 case 'lgRequest':
  if(!E.master(next,'goods',a.sku)||!int(a.qty)||!iso(a.due)||!str(a.owner))throw Error('请选择商品，填写有效需求数量、交期和申请人');
  d.requests.push({...c,sku:a.sku,qty,due:a.due,owner:a.owner,status:'待转生产单'});break;
 case 'lgConvert':{
  const q=d.requests.find(x=>x.id===a.ref);
  if(!q||q.status!=='待转生产单'||!str(a.no)||!str(a.factory))throw Error('仅未转单的生产请求可转换');
  next=M.apply(next,{kind:'order',id:a.id+':order',no:a.no,sku:q.sku,qty:q.qty,due:q.due,factory:a.factory});
  const x=next.logistics.requests.find(i=>i.id===a.ref);
  x.no=a.no;x.status='已转生产单';break;
 }
 case 'lgShip':{
  const o=next.orders.find(x=>x.no===a.no);
  if(!o||!warehouse(next,a.warehouse)||!int(a.qty)||!str(a.party)||qty>batchAvailable(next,a.no,a.warehouse))throw Error('出库须关联生产单，且不得超过本仓可用的该单成品');
  d.shipments.push({...c,no:o.no,sku:o.sku,warehouse:a.warehouse,party:a.party,qty});move('生产出库','goods',o.sku,a.warehouse,-qty);break;
 }
 case 'lgReturn':{
  const x=d.shipments.find(x=>x.id===a.ref);
  if(!x||!int(a.good,0)||!int(a.bad,0)||Number(a.good)+Number(a.bad)<1||(Number(a.bad)>0&&!str(a.note)))throw Error('退货须关联原出库单，次品须写明原因');
  const old=d.returns.filter(y=>y.ref===x.id),g=Number(a.good),b=Number(a.bad);
  if(g+b+sum(old,'good')+sum(old,'bad')>x.qty)throw Error('累计退货量不得超过原出库量');
  d.returns.push({...c,ref:x.id,no:x.no,sku:x.sku,warehouse:x.warehouse,good:g,bad:b});
  if(g)move('出库退货','goods',x.sku,x.warehouse,g);break;
 }
 case 'lgDefect':{
  const x=d.returns.find(x=>x.id===a.ref);
  if(!x||!int(a.qty)||!str(a.note)||!str(a.party)||sum(d.defects.filter(y=>y.ref===x.id),'qty')+qty>x.bad)throw Error('只能按退货来源的次品数量返厂，填写接收方和原因');
  d.defects.push({...c,ref:x.id,no:x.no,sku:x.sku,qty,party:a.party});break;
 }
 case 'lgNotice':{
  const po=next.ext.activity.find(x=>x.type==='po'&&x.id===a.ref);
  if(!po||!int(a.qty)||!warehouse(next,a.warehouse)||sum(d.notices.filter(x=>x.ref===po.id),'qty')+qty>po.qty)throw Error('发货登记须关联采购单，且合计不能超过采购数量');
  d.notices.push({...c,ref:po.id,sku:po.sku,warehouse:a.warehouse,qty,posted:0});break;
 }
 case 'lgConfirm':{
  const n=d.notices.find(x=>x.id===a.ref);
  if(!n||!int(a.qty)||n.posted+qty>n.qty)throw Error('到货数量不能超过本发货单未入库数量');
  next=E.update(next,{id:a.id+':in',kind:'flow',type:'materialin',sku:n.sku,warehouse:n.warehouse,qty,ref:n.ref,note:'来自物料发货 '+n.id,date:a.date});
  next.logistics.notices.find(x=>x.id===a.ref).posted+=qty;break;
 }
 case 'lgIssue':{
  if(!E.master(next,'material',a.sku)||!warehouse(next,a.warehouse)||!E.master(next,'warehouse',a.to)||a.warehouse===a.to||!next.orders.some(x=>x.no===a.no)||!int(a.qty)||qty>E.sum(next,'material',a.sku,a.warehouse))throw Error('发料必须关联生产单，选择不同仓库，数量不得超过库存');
  d.issues.push({...c,no:a.no,sku:a.sku,warehouse:a.warehouse,to:a.to,qty});move('生产发料','material',a.sku,a.warehouse,-qty);move('生产发料','material',a.sku,a.to,qty);break;
 }
 case 'lgRecall':{
  const x=d.issues.find(x=>x.id===a.ref);
  if(!x||!int(a.qty)||sum(d.recalls.filter(y=>y.ref===x.id),'qty')+qty>x.qty||qty>E.sum(next,'material',x.sku,x.to))throw Error('回料须关联原发料单，不得超过待回量或接收仓现存量');
  d.recalls.push({...c,ref:x.id,no:x.no,sku:x.sku,warehouse:x.to,to:x.warehouse,qty});move('生产回料','material',x.sku,x.to,-qty);move('生产回料','material',x.sku,x.warehouse,qty);break;
 }
 }
 next.actions.push(a.id);return next;
}
function variants(s){
 const r=new Map();
 for(const x of F.store(s).cuts){const key=JSON.stringify([x.sku,x.color,x.size]);const o=r.get(key)||{sku:x.sku,color:x.color,size:x.size,qty:0};o.qty+=x.qty;r.set(key,o);}
 return [...r.values()];
}
function report(s,kind,today){
 if(kind==='variants')return variants(s);
 if(kind==='prodpo')return E.cfg(s).activity.filter(x=>x.type==='po'&&x.production);
 const d=store(s);
 if(kind==='analysis'){
  const rs=new Map();for(const x of [...d.shipments,...d.returns]){const key=x.date+'|'+x.sku;const r=rs.get(key)||{date:x.date,sku:x.sku,out:0,good:0,bad:0};if(x.ref){r.good+=x.good;r.bad+=x.bad;}else r.out+=x.qty;rs.set(key,r);} return [...rs.values()];
 }
 const rows=s.orders.map(o=>({...o,stock:M.stock(s,o.no),sent:shipped(s,o.no)}));
 if(kind==='dashboard')return rows;
 return rows.filter(o=>iso(o.due)&&o.due<today&&o.planned>(kind==='lateship'?o.sent:o.stock));
}
globalThis.erpLogistics={pages,kinds,store,shipped,batchAvailable,apply,report};
})();
