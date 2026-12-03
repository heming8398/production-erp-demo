(() => {
const pages={'用料中心':'bom','工序外发管理':'outsource','外发回收记录':'recovery','供应商对账':'reconcile','薪资计件':'piece','外发回收报表':'outreport','生产成本报表':'costreport'};
const kinds=new Set(['bom','outsource','recovery','reconcile','piece']);
const E=globalThis.erpExtra;
const store=s=>s.links||{bom:[],outsource:[],recovery:[],reconcile:[],piece:[]};
const int=(x,min=1,max=100000000)=>typeof x!=='boolean'&&/^\d+$/.test(String(x??''))&&Number.isSafeInteger(Number(x))&&Number(x)>=min&&Number(x)<=max;
const n=x=>Number(x);
const moneyProduct=(a,b)=>{const x=a*b;if(!Number.isSafeInteger(x))throw Error('金额超出演示可记录范围');return x;};
const total=(rows,key)=>rows.reduce((t,x)=>t+x[key],0);
function update(s,a){
 if(!a.id||!kinds.has(a.kind))throw Error('缺少操作编号或业务类型');
 if(s.actions.includes(a.id))return s;
 const next=JSON.parse(JSON.stringify(s));next.links=store(next);const p=next.links;
 let record={id:'LINK-'+a.id,date:a.date,note:a.note||''};
 if(a.kind==='bom'){
  if(!E.master(s,'goods',a.sku)||!E.master(s,'material',a.material)||!int(a.milli,1,1000000)||!int(a.waste,0,10000))throw Error('选择商品与物料，并填写有效用量和损耗');
  if(E.master(s,'material',a.material).unit!=='米')throw Error('此演示的 BOM 用量只支持单位为米的物料');
  if(p.bom.some(x=>x.sku===a.sku&&x.material===a.material))throw Error('同一商品的同一物料已存在用量记录');
  Object.assign(record,{sku:a.sku,material:a.material,milli:n(a.milli),waste:n(a.waste)});
 }else if(a.kind==='outsource'){
  const o=s.orders.find(x=>x.no===a.no);
  if(!o||!E.master(s,'supplier',a.supplier)||!a.stage||!int(a.qty)||!int(a.cents,0,100000000))throw Error('选择生产单与演示供应商，并填写工序、外发数和单价');
  if(total(p.outsource.filter(x=>x.no===a.no&&x.stage===a.stage),'qty')+n(a.qty)>o.planned)throw Error('同一工序累计外发不得超过生产单计划数');
  Object.assign(record,{no:a.no,sku:o.sku,stage:a.stage,supplier:a.supplier,qty:n(a.qty),cents:n(a.cents)});
 }else if(a.kind==='recovery'){
  const d=p.outsource.find(x=>x.id===a.ref);
  if(!d||!int(a.good,0)||!int(a.bad,0)||n(a.good)+n(a.bad)===0||(n(a.bad)>0&&!a.note))throw Error('选择外发单，填写回收数量；有不合格品须写明原因');
  const rr=p.recovery.filter(x=>x.ref===d.id);
  if(total(rr,'good')+total(rr,'bad')+n(a.good)+n(a.bad)>d.qty)throw Error('累计回收数不得超过外发数');
  Object.assign(record,{ref:d.id,no:d.no,stage:d.stage,sku:d.sku,supplier:d.supplier,good:n(a.good),bad:n(a.bad),cents:d.cents});
 }else if(a.kind==='reconcile'){
  const r=p.recovery.find(x=>x.id===a.ref);
  if(!r||r.good<1||p.reconcile.some(x=>x.ref===a.ref))throw Error('必须关联尚未对账且有合格数的回收记录');
  Object.assign(record,{ref:r.id,no:r.no,supplier:r.supplier,qty:r.good,cents:moneyProduct(r.good,r.cents),status:'对账草稿'});
 }else{
  const o=s.orders.find(x=>x.no===a.no);
  if(!o||!a.worker||!a.stage||!int(a.qty)||!int(a.cents,0,100000000))throw Error('请选择生产单并填写演示工号、工序、件数和单价');
  if(total(p.piece.filter(x=>x.no===a.no&&x.stage===a.stage),'qty')+n(a.qty)>o.good)throw Error('同工序累计计件量不得超过该单已验合格量');
  Object.assign(record,{no:o.no,stage:a.stage,worker:a.worker,qty:n(a.qty),cents:n(a.cents),amount:moneyProduct(n(a.qty),n(a.cents)),status:'计件草稿'});
 }
 p[a.kind].push(record);next.actions.push(a.id);return next;
}
function materialRequirement(s,b){
 const pol=s.orders.filter(x=>x.sku===b.sku).reduce((n,x)=>n+x.planned,0);
 return {planned:pol,need:b.milli*pol*(10000+b.waste)/10000000};
}
globalThis.erpLinks={pages,kinds,store,update,materialRequirement};
})();
