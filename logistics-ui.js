const H=globalThis.erpLogistics;
const lgLabels={lgRequest:'新建生产请求',lgConvert:'转为生产单',lgShip:'登记生产出库',lgReturn:'登记出库退货',lgDefect:'登记次品返厂',lgNotice:'登记供应商发货',lgConfirm:'确认到货入库',lgIssue:'登记生产发料',lgRecall:'登记生产回料'};
const lgModes={request:['lgRequest','lgConvert'],ship:['lgShip'],return:['lgReturn'],defect:['lgDefect'],notice:['lgNotice','lgConfirm'],issue:['lgIssue'],recall:['lgRecall']};
function lgForm(){
 if(!lgLabels[mode])return '';
 const d=H.store(s),e=E.cfg(s);
 const sel=(label,rows)=>options(label,'ref',rows.map(x=>[x.id,x.id+' · '+(x.sku||'')]));
 const allW=[...new Set([...e.masters.warehouse.map(x=>x.code),...s.moves.map(x=>x.warehouse)])].map(x=>[x,x]);
 const ord=options('生产单','no',s.orders.map(x=>[x.no,x.no+' · '+x.sku]));
 const wh=options('仓库','warehouse',allW),to=options('接收仓','to',dataset('warehouse'));
 const fields={
 lgRequest:options('商品','sku',dataset('goods'))+qty('需求件数','qty',1)+inp('交期','due','date')+inp('申请人（虚构）','owner'),
 lgConvert:sel('待转生产请求',d.requests.filter(x=>x.status==='待转生产单'))+inp('新生产单号','no')+inp('加工组（虚构）','factory'),
 lgShip:ord+wh+qty('出库件数','qty',1)+inp('接收方（虚构）','party'),
 lgReturn:sel('原生产出库单',d.shipments)+qty('合格退货件数','good')+qty('次品退货件数','bad'),
 lgDefect:sel('原退货单',d.returns.filter(x=>x.bad>0))+qty('返厂件数','qty',1)+inp('接收工厂（虚构）','party'),
 lgNotice:sel('采购单',e.activity.filter(x=>x.type==='po'))+wh+qty('供应商发货量','qty',1),
 lgConfirm:sel('未全部到货的发货单',d.notices.filter(x=>x.posted<x.qty))+qty('本次确认到货量','qty',1),
 lgIssue:ord+options('物料','sku',dataset('material'))+wh+to+qty('发料数量','qty',1),
 lgRecall:sel('原发料单',d.issues)+qty('回料数量','qty',1)
 };
 return '<form class="box" data-kind="'+mode+'"><h2>'+lgLabels[mode]+'</h2><div class="fields">'+fields[mode]+'<label>原因或备注<input name="note"></label></div><button>保存演示记录</button> <button type="button" class="light" data-mode="">取消</button></form>';
}
function lgRows(k){
 const d=H.store(s),m=xs=>xs.filter(searchMatch);
 if(k==='request')return table(['请求号','商品','需求量','交期','申请人','状态','生产单'],m(d.requests).map(x=>[x.id,x.sku,x.qty,x.due,x.owner,x.status,x.no||'']));
 if(k==='ship')return table(['出库单','生产单','商品','仓库','接收方','数量','当前该单可出','日期'],m(d.shipments).map(x=>[x.id,x.no,x.sku,x.warehouse,x.party,x.qty,H.batchAvailable(s,x.no,x.warehouse),x.date]));
 if(k==='return')return table(['退货单','来源出库','商品','原仓','合格返库','次品隔离','原因'],m(d.returns).map(x=>[x.id,x.ref,x.sku,x.warehouse,x.good,x.bad,x.note]));
 if(k==='defect')return table(['返厂单','原退货单','商品','接收工厂','数量','原因'],m(d.defects).map(x=>[x.id,x.ref,x.sku,x.party,x.qty,x.note]));
 if(k==='notice')return table(['发货单','关联采购','物料','到货仓','发货量','已确认入库量','待收'],m(d.notices).map(x=>[x.id,x.ref,x.sku,x.warehouse,x.qty,x.posted,x.qty-x.posted]));
 if(k==='issue'||k==='recall')return table(['单据','生产单','来源发料','物料','发出仓','接收仓','数量'],m(k==='issue'?d.issues:d.recalls).map(x=>[x.id,x.no,x.ref||'',x.sku,x.warehouse,x.to,x.qty]));
 const rs=m(H.report(s,k,new Date().toISOString().slice(0,10)));
 if(k==='variants')return table(['款号','颜色','尺码','实际裁床数'],rs.map(x=>[x.sku,x.color,x.size,x.qty]));
 if(k==='analysis')return table(['业务日','商品','实际出库','合格退回','次品退回'],rs.map(x=>[x.date,x.sku,x.out,x.good,x.bad]));
 if(k==='prodpo')return table(['采购单','生产单','物料','采购数','预计到货'],rs.map(x=>[x.id,x.production,x.sku,x.qty,x.due]));
 return table(['生产单','商品','交期','计划','累计完工','合格','生产入库','合格净出库'],rs.map(x=>[x.no,x.sku,x.due,x.planned,x.done,x.good,x.stock,x.sent]));
}
function lgDraw(k){
 const buttons=(lgModes[k]||[]).map(x=>'<button data-mode="'+x+'">'+lgLabels[x]+'</button>').join(' ');
 const info={ship:'出库同时检查原生产单入库余额和该仓实际可用库存。普通调拨不追溯至生产批次。',return:'合格退货才恢复原仓可用库存；次品单独登记。',notice:'仅发货不增加库存；到货确认同时生成采购关联入库记录。',prodpo:'仅展示明确关联到生产单的采购单。'};
 page.innerHTML='<h1>'+esc(item)+'</h1><p class="sub">'+(info[k]||'使用虚构数据和独立业务口径，不连接实际供应商、仓库或秦丝。')+'</p>'+(buttons?'<div class="top-actions">'+buttons+'</div>':'')+lgForm()+'<div class="box">'+find()+'<div id="rows">'+lgRows(k)+'</div></div>';
}
