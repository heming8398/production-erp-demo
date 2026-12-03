const L=globalThis.erpLinks;
function linksForm(k){
 const orders=options('生产单','no',s.orders.map(x=>[x.no,x.no+' · '+x.sku]));
 const t=L.store(s), linkOptions=(label,arr)=>options(label,'ref',arr.map(x=>[x.id,x.id+' · '+x.no]));
 const f={
 bom:options('商品','sku',dataset('goods'))+options('物料','material',dataset('material'))+qty('单件用量（毫米）','milli',1)+qty('损耗（基点，100＝1%）','waste',0),
 outsource:orders+options('加工方','supplier',dataset('supplier'))+inp('工序','stage')+qty('发出件数','qty',1)+qty('每件加工费（分）','cents',0),
 recovery:linkOptions('来源外发单',t.outsource)+qty('合格回收件数','good')+qty('不合格回收件数','bad'),
 reconcile:linkOptions('来源回收记录',t.recovery.filter(x=>x.good>0&&!t.reconcile.some(d=>d.ref===x.id))),
 piece:orders+inp('演示工号','worker')+inp('工序','stage')+qty('合格计件数','qty',1)+qty('单价（分）','cents',0)
 };
 return '<form class="box" data-kind="'+k+'"><h2>登记'+esc(item)+'</h2><div class="fields">'+f[k]+'<label>备注<input name="note"></label></div><button>保存演示记录</button> <button type="button" class="light" data-mode="">取消</button></form>';
}
const money=n=>(n/100).toFixed(2);
function linksRows(k){
 const p=L.store(s),f=xs=>xs.filter(x=>searchMatch(x));
 if(k==='bom')return table(['商品','物料','用量（毫米/件）','损耗（基点）','计划件数','预计物料（米）'],f(p.bom).map(x=>{const r=L.materialRequirement(s,x);return [x.sku,x.material,x.milli,x.waste,r.planned,r.need.toFixed(3)];}));
 if(k==='outsource'||k==='outreport')return table(['外发单','生产单','工序','加工方','发出','合格回收','不合格回收','未回收'],f(p.outsource).map(x=>{const r=p.recovery.filter(y=>y.ref===x.id);let g=r.reduce((t,y)=>t+y.good,0),b=r.reduce((t,y)=>t+y.bad,0);return [x.id,x.no,x.stage,x.supplier,x.qty,g,b,x.qty-g-b];}));
 if(k==='recovery')return table(['回收单','来源外发','生产单','工序','合格','不合格','备注'],f(p.recovery).map(x=>[x.id,x.ref,x.no,x.stage,x.good,x.bad,x.note]));
 if(k==='reconcile')return table(['对账草稿号','来源回收','供应商','计费件数','金额（元）','状态'],f(p.reconcile).map(x=>[x.id,x.ref,x.supplier,x.qty,money(x.cents),x.status]));
 if(k==='piece')return table(['计件草稿号','生产单','工序','演示工号','合格件数','金额（元）','状态'],f(p.piece).map(x=>[x.id,x.no,x.stage,x.worker,x.qty,money(x.amount),x.status]));
 return table(['生产单','示例委外费用（元）','示例计件费用（元）','口径'],f(s.orders).map(o=>[o.no,money(p.reconcile.filter(x=>x.no===o.no).reduce((t,x)=>t+x.cents,0)),money(p.piece.filter(x=>x.no===o.no).reduce((t,x)=>t+x.amount,0)),'仅展示草稿两项，不是总成本']));
}
function linksDraw(k){
 page.innerHTML='<h1>'+esc(item)+'</h1><p class="sub">仅为虚构演示；外发回收不会自动记库存，财务草稿不会发起付款或过账。</p>'+(L.kinds.has(k)?'<div class="top-actions"><button data-mode="linked">登记'+esc(item)+'</button></div>':'')+(mode==='linked'?linksForm(k):'')+'<div class="box">'+find()+'<div id="rows">'+linksRows(k)+'</div></div>';
}
