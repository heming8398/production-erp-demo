const F=globalThis.erpFloor;
function floorForm(k){
 const t=F.store(s),origin=k==='repair'?'internal':'outsourced';
 const label={cut:'裁床编菲',report:'按菲票报工',repairOpen:'登记返修',repairCheck:'登记返修复检'}[mode];
 if(!label)return '';
 const source=origin==='internal'?F.inspections(s):L.store(s).recovery;
 const list=xs=>xs.map(x=>[x.id,x.id+' · '+x.no]);
 const o=options('生产单','no',s.orders.map(x=>[x.no,x.no+' · '+x.sku]));
 const f={cut:o+inp('床次','bed')+inp('颜色','color')+inp('尺码','size')+qty('裁床总数','qty',1)+qty('每捆件数','bundle',1),report:options('菲票','ref',list(t.tickets))+inp('工序','stage')+inp('演示工号','worker')+qty('本次报工件数','qty',1),
 repairOpen:options('不合格来源','ref',list(source.filter(x=>x.bad>0)))+qty('返修件数','qty',1),repairCheck:options('返修单','ref',list(t.repairs.filter(x=>x.origin===origin&&F.repairStats(s,x.id).left>0)))+qty('复检合格数','good')+qty('复检不合格数','bad')};
 return '<form class="box" data-kind="'+mode+'"><h2>'+label+'</h2><div class="fields">'+f[mode]+(mode.startsWith('repair')?'<input type="hidden" name="origin" value="'+origin+'">':'')+'<label>原因或备注<input name="note"></label></div><button>保存演示记录</button> <button type="button" class="light" data-mode="">取消</button></form>';
}
function floorRows(k){
 const t=F.store(s),matches=xs=>xs.filter(searchMatch);
 if(k==='cut')return table(['裁床编号','生产单','商品','床次','颜色','尺码','实际裁床数','每捆数','票数'],matches(t.cuts).map(c=>[c.id,c.no,c.sku,c.bed,c.color,c.size,c.qty,c.bundle,t.tickets.filter(x=>x.cut===c.id).length]));
 if(k==='tickets')return table(['菲票号','生产单','床次','颜色','尺码','菲票件数','已报工种数'],matches(t.tickets).map(x=>[x.id,x.no,x.bed,x.color,x.size,x.qty,new Set(t.reports.filter(y=>y.ref===x.id).map(y=>y.stage)).size]));
 if(k==='opreport'){
  const d=new Map();for(const r of matches(t.reports)){const key=JSON.stringify([r.no,r.stage,r.worker]);const old=d.get(key)||[r.no,r.stage,r.worker,0,0];old[3]+=r.qty;old[4]++;d.set(key,old);}
  return table(['生产单','工序','演示工号','报工件数','报工次数'],[...d.values()]);
 }
 const origin=k==='repair'?'internal':'outsourced';
 return table(['返修号','原检验单','生产单','返修数量','复检合格','仍不合格','待复检','原因'],matches(t.repairs.filter(x=>x.origin===origin)).map(x=>{const n=F.repairStats(s,x.id);return [x.id,x.source,x.no,x.qty,n.pass,n.fail,n.left,x.note];}));
}
function floorDraw(k){
 const buttons=k==='cut'?'<button data-mode="cut">新增裁床编菲</button>':k==='tickets'?'<button data-mode="report">按菲票报工</button> <button class="light" data-print="tickets">打印当前菲票</button>':k==='opreport'?'':'<button data-mode="repairOpen">登记返修</button> <button class="light" data-mode="repairCheck">登记返修复检</button>';
 const notes=k==='tickets'?'可打印筛选后的票号与分捆信息；当前采用手工选择菲票，不支持扫码或云打印。':k==='opreport'?'各工序分别统计，避免将同一件的多工序报工相加作为总完工数。':k==='outrepair'?'外发返修单独记复检，不自动更改库存或供应商对账。':'仅使用虚构数据。数量与工序规则为独立演示。';
 page.innerHTML='<h1>'+esc(item)+'</h1><p class="sub">'+notes+'</p><div class="top-actions">'+buttons+'</div>'+floorForm(k)+'<div class="box">'+find()+'<div id="rows">'+floorRows(k)+'</div></div>';
}
document.addEventListener('click',e=>{
 if(!e.target.closest('[data-print=tickets]'))return;
 const xs=F.store(s).tickets.filter(searchMatch);if(!xs.length){status('没有可打印的菲票',true);return;}
 const root=document.getElementById('printout');
 root.innerHTML=xs.map(x=>'<section class="ticket"><h2>裁床菲票 · 演示</h2><strong>'+esc(x.id)+'</strong><p>生产单 '+esc(x.no)+'　商品 '+esc(x.sku)+'</p><p>床次 '+esc(x.bed)+'　颜色 '+esc(x.color)+'　尺码 '+esc(x.size)+'　数量 '+x.qty+'</p></section>').join('');
 window.print();
});
