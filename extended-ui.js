const E=globalThis.erpExtra;
const extraPages=new Set([...Object.keys(E.masterPages),...Object.keys(E.flowPages),...E.reportPages]);
const options=(label,key,data,optional=false)=>'<label>'+esc(label)+'<select name="'+key+'" '+(optional?'':'required')+'><option value="">'+(optional?'不关联':'请选择')+'</option>'+data.map(([v,n])=>'<option value="'+esc(v)+'">'+esc(n)+'</option>').join('')+'</select></label>';
const dataset=(kind)=>E.cfg(s).masters[kind].map(x=>[x.code,x.code+' · '+x.name]);
const docset=(kind)=>E.cfg(s).activity.filter(x=>x.type===kind).map(x=>[x.id,x.id+' · '+x.sku+' · '+x.qty]);
const searchMatch=x=>match(...Object.values(x));
function extraForm(){
 if(mode!=='extra')return '';
 const m=E.masterPages[item],f=E.flowPages[item],d=E.defs[f];
 let fields='';
 if(m)fields=inp('编码','code')+inp('名称','name')+(['goods','material'].includes(m)?inp('单位','unit'):'')+(m==='pattern'?options('设计款','ref',dataset('design')):'');
 else if(f==='po')fields=options('物料','sku',dataset('material'))+options('供应商','ref',dataset('supplier'))+qty('采购量','qty',1)+inp('预计到货','due','date')+options('关联生产单','production',s.orders.map(x=>[x.no,x.no+' · '+x.sku]),true);
 else if(f==='plan')fields=options('商品','sku',dataset('goods'))+qty('计划量','qty',1)+inp('负责人','owner')+inp('计划日期','due','date');
 else if(f==='schedule')fields=options('生产单','ref',s.orders.map(x=>[x.no,x.no+' · '+x.sku]))+qty('排产量','qty',1)+inp('生产组','owner')+inp('排产日期','due','date');
 else if(d){
  const warehouses=[...new Set([...E.cfg(s).masters.warehouse.map(x=>x.code),...s.moves.map(x=>x.warehouse)])].map(x=>[x,x]);
  fields=options(d.kind==='goods'?'商品':'物料','sku',dataset(d.kind))+options(d.dir==='transfer'?'来源仓库':'仓库','warehouse',warehouses)+qty(d.dir==='count'?'实际盘点数':'数量','qty',d.dir==='count'?0:1);
  if(d.dir==='transfer')fields+=options('目标仓库','to',dataset('warehouse'));
  if(d.po)fields+=options('来源采购单','ref',docset('po'),true);
  if(d.issue)fields+=options('来源领料单','ref',docset('materialissue'));
  if(d.receive)fields+=options('来源入库单','ref',docset('materialin'));
  if(d.order)fields+=options('生产单','ref',s.orders.map(x=>[x.no,x.no+' · '+x.sku]));
 }
 fields+=(d?.dir==='count'?inp('差异说明','note'):'<label>备注<input name="note"></label>');
 return '<form class="box" data-kind="'+(m?'master':'flow')+'" data-type="'+esc(m||f)+'"><h2>新增'+esc(item)+'</h2><div class="fields">'+fields+'</div><button>保存演示记录</button> <button type="button" data-mode="" class="light">取消</button></form>';
}
function extraRows(){
 const e=E.cfg(s),m=E.masterPages[item],f=E.flowPages[item],d=E.defs[f];
 if(m){
  const data=e.masters[m].filter(searchMatch);
  const warehouses=[...new Set([...e.masters.warehouse.map(x=>x.code),...s.moves.map(x=>x.warehouse)])];
  return table(['编码','名称','单位／关联','库存合计','备注'],data.map(x=>[x.code,x.name,x.unit||x.ref||'—',['material','goods'].includes(m)?warehouses.reduce((t,w)=>t+E.sum(s,m,x.code,w),0):'—',x.note]));
 }
 const flows=(types)=>e.activity.filter(x=>types.includes(x.type)&&searchMatch(x));
 const docTable=(rows)=>table(['单据编号','商品或物料','仓库 → 目标仓','数量','盘点前','关联单据','日期／排期','负责人','备注'],rows.map(x=>[x.id,x.sku,x.to?x.warehouse+' → '+x.to:x.warehouse,x.qty,x.before??'',x.ref,x.due||x.date,x.owner,x.note]));
 if(f)return docTable(flows([f]));
 if(item==='物料库存流水')return table(['单据编号','物料','仓库','增减','日期'],e.ledger.filter(x=>x.kind==='material'&&searchMatch(x)).map(x=>[x.id,x.sku,x.warehouse,x.qty,x.date]));
 if(item==='成品入库报表')return table(['单据编号','款号','入库仓','曾复核','状态','净入库'],(s.receipts||[]).filter(searchMatch).map(x=>[x.id,x.sku,x.warehouse,x.posted,x.status,x.status==='撤销'?0:x.posted]));
 if(item==='生产明细'||item==='生产报表')return table(['生产单','商品','加工厂','下单','完工','合格','净入库','交期'],s.orders.filter(searchMatch).map(x=>[x.no,x.sku,x.factory,x.planned,x.done,x.good,M.stock(s,x.no),x.due]));
 if(item==='质检统计')return table(['生产单','检验合计','合格','不合格','合格率'],s.orders.filter(searchMatch).map(x=>[x.no,x.good+x.bad,x.good,x.bad,x.good+x.bad?(100*x.good/(x.good+x.bad)).toFixed(1)+'%':'—']));
 const lookup={'物料入库报表':['materialin'],'物料出库报表':['materialout','materialissue','supplierreturn'],'物料调拨报表':['materialmove'],'物料采购报表':['po'],'物料领料报表':['materialissue','materialreturn']};
 return docTable(flows(lookup[item]||[]));
}
function extraDraw(){
 const mayAdd=E.masterPages[item]||E.flowPages[item];
 page.innerHTML='<h1>'+esc(item)+'</h1><p class="sub">'+(mayAdd?'可使用虚构数据试录，当前仅存于此浏览器。':'根据当前浏览器的演示单据汇总；统计口径不是秦丝原版的验收结论。')+'</p>'+(mayAdd?'<div class="top-actions"><button data-mode="extra">新增'+esc(item)+'</button></div>':'')+extraForm()+'<div class="box">'+find()+'<div id="rows">'+extraRows()+'</div></div>';
}
