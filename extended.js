(() => {
const masterPages={'商品信息':'goods','物料信息':'material','仓库管理':'warehouse','供应商管理':'supplier','客户管理':'customer','设计款管理':'design','版单管理':'pattern'};
const flowPages={'成品出库':'finishedout','成品调拨':'finishedmove','成品盘点':'finishedcount','物料采购':'po','物料入库':'materialin','物料出库':'materialout','物料调拨':'materialmove','物料盘点':'materialcount','物料领料':'materialissue','领料退料':'materialreturn','物料采购退货':'supplierreturn','生产计划单':'plan','生产排产':'schedule'};
const reportPages=new Set(['物料库存流水','成品入库报表','物料入库报表','物料出库报表','物料调拨报表','物料采购报表','物料领料报表','质检统计','生产明细','生产报表']);
const dict={goods:'商品',material:'物料',warehouse:'仓库',supplier:'供应商',customer:'客户',design:'设计款',pattern:'版单'};
const defs={
 finishedout:{kind:'goods',dir:-1},finishedmove:{kind:'goods',dir:'transfer'},finishedcount:{kind:'goods',dir:'count'},
 materialin:{kind:'material',dir:1,po:true},materialout:{kind:'material',dir:-1},materialmove:{kind:'material',dir:'transfer'},materialcount:{kind:'material',dir:'count'},
 materialissue:{kind:'material',dir:-1,order:true},materialreturn:{kind:'material',dir:1,issue:true},supplierreturn:{kind:'material',dir:-1,receive:true}
};
const cfg=(s)=>s.ext || {masters:{
 goods:[{code:'样品款 A',name:'样品款 A',unit:'件'},{code:'样品款 B',name:'样品款 B',unit:'件'}],
 material:[{code:'M-001',name:'演示主面料',unit:'米'}],warehouse:[{code:'原料仓',name:'原料仓'},{code:'成品仓',name:'成品仓'},{code:'试验仓',name:'试验仓'}],supplier:[{code:'S-001',name:'演示供应商'}],customer:[],design:[],pattern:[]
 },activity:[],ledger:[]};
const int=(n,min)=>String(n??'').trim()!==''&&Number.isSafeInteger(Number(n))&&Number(n)>=min&&Number(n)<=1000000000;
const sum=(s,kind,sku,warehouse)=>{
 const ops=cfg(s).ledger.filter(x=>x.kind===kind&&x.sku===sku&&x.warehouse===warehouse);
 const src=kind==='goods'?(s.moves||[]).filter(x=>x.sku===sku&&x.warehouse===warehouse):[];
 return [...ops,...src].reduce((t,x)=>t+x.qty,0);
};
const master=(s,kind,code)=>cfg(s).masters[kind]?.find(x=>x.code===code);
const records=(s,type)=>cfg(s).activity.filter(x=>x.type===type);
function update(s,a){
 if(!a.id)throw Error('缺少操作编号');
 if(s.actions.includes(a.id))return s;
 const next=JSON.parse(JSON.stringify(s));next.ext=cfg(next);const e=next.ext;
 if(a.kind==='master'){
  if(!dict[a.type]||!a.code?.trim()||!a.name?.trim()||master(next,a.type,a.code))throw Error('编码与名称必填，且编码不能重复');
  if(a.type==='pattern'&&!master(next,'design',a.ref))throw Error('版单必须关联设计款');
  e.masters[a.type].push({code:a.code,name:a.name,unit:a.unit||'',ref:a.ref||'',note:a.note||''});
 }else {
  const t=a.type,d=defs[t],n=Number(a.qty);
  const rec={id:'DOC-'+a.id,type:t,date:a.date,sku:a.sku||'',warehouse:a.warehouse||'',to:a.to||'',qty:n,ref:a.ref||'',note:a.note||'',due:a.due||'',owner:a.owner||''};
  if(!Object.values(flowPages).includes(t))throw Error('此单据类型不可用');
  if(!int(a.qty,d?.dir==='count'?0:1))throw Error('请输入有效的整数数量');
  if(d){
   if(!master(next,d.kind,a.sku)||(!master(next,'warehouse',a.warehouse)&&!next.moves.some(x=>x.warehouse===a.warehouse)))throw Error('请先维护商品/物料和仓库');
   if(d.order&&!next.orders.some(x=>x.no===a.ref))throw Error('领料必须关联生产单');
   if(d.issue){
    const issue=e.activity.find(x=>x.id===a.ref&&x.type==='materialissue');
    if(!issue||issue.sku!==a.sku||issue.warehouse!==a.warehouse||records(next,'materialreturn').filter(x=>x.ref===issue.id).reduce((t,x)=>t+x.qty,0)+n>issue.qty)throw Error('退料必须关联同仓同物料的领料单且不超过已领量');
   }
   if(d.receive){
    const r=e.activity.find(x=>x.id===a.ref&&x.type==='materialin');
    if(!r||r.sku!==a.sku||r.warehouse!==a.warehouse||records(next,'supplierreturn').filter(x=>x.ref===r.id).reduce((t,x)=>t+x.qty,0)+n>r.qty)throw Error('采购退货必须关联同仓同物料的入库单且不超过原入库量');
   }
   if(d.po&&a.ref){
    const po=e.activity.find(x=>x.id===a.ref&&x.type==='po');
    if(!po||po.sku!==a.sku||records(next,'materialin').filter(x=>x.ref===po.id).reduce((t,x)=>t+x.qty,0)+n>po.qty)throw Error('关联采购入库不能超过采购剩余数量');
   }
   const before=sum(next,d.kind,a.sku,a.warehouse);
   const add=(w,q)=>{if(q)e.ledger.push({id:rec.id,type:t,kind:d.kind,sku:a.sku,warehouse:w,qty:q,date:a.date});};
   if(d.dir==='transfer'){
    if(!master(next,'warehouse',a.to)||a.to===a.warehouse)throw Error('请选择不同的目标仓库');
    if(n>before)throw Error('库存不足，不能调拨');
    add(a.warehouse,-n);add(a.to,n);
   }else{
    const delta=d.dir==='count'?n-before:n*d.dir;
    if(before+delta<0)throw Error('库存不足，不能出库');
    if(d.dir==='count'){if(!a.note)throw Error('盘点必须填写差异说明');rec.before=before;}
    add(a.warehouse,delta);
   }
  }else if(t==='po'){
   if(a.production&&!next.orders.some(x=>x.no===a.production))throw Error('关联生产单不存在');
   rec.production=a.production||'';
   if(!master(next,'material',a.sku)||!master(next,'supplier',a.ref))throw Error('选择物料和供应商');
  }else if(t==='plan'){
   if(!master(next,'goods',a.sku)||!a.due||!a.owner)throw Error('选择计划商品，填写负责人和日期');
  }else if(t==='schedule'){
   let order=next.orders.find(x=>x.no===a.ref);
   if(!order||!a.due||!a.owner||order.planned<n)throw Error('排产必须关联生产单及排期，数量不得超计划');
   if(records(next,'schedule').filter(x=>x.ref===a.ref).reduce((t,x)=>t+x.qty,0)+n>order.planned)throw Error('累计排产数量不能超过计划');
   rec.sku=order.sku;
  }
  e.activity.push(rec);
 }
 next.actions.push(a.id);return next;
}
globalThis.erpExtra={masterPages,flowPages,reportPages,dict,defs,cfg,sum,master,update};
})();
