const A=globalThis.erpAdmin;
const admTitle={ieRate:'登记新物料单价',ieQuote:'保存核价版本',sysConfig:'修改工作区设置',sysControl:'变更写入状态'};
const price=c=>(c/100).toFixed(2);
function admForm(){
 if(!admTitle[mode])return '';
 const cfg=A.config(s), f={
 ieRate:options('物料（米）','material',E.cfg(s).masters.material.filter(x=>x.unit==='米').map(x=>[x.code,x.code+' · '+x.name]))+qty('单价（分／米）','cents')+'<label>调价备注<input name="note"></label>',
 ieQuote:options('商品','sku',dataset('goods'))+qty('工费（分／件）','cents')+inp('核价说明','note'),
 sysConfig:'<label>工作区名称<input name="name" required maxlength="60" value="'+esc(cfg.name)+'"></label><label>打印页脚<input name="memo" maxlength="120" value="'+esc(cfg.memo)+'"></label>',
 sysControl:options('切换至','decision',A.locked(s)?[['恢复','恢复写入']]:[['冻结','冻结写入']])+inp('变更原因','note')
 };
 return '<form class="box" data-kind="'+mode+'"><h2>'+admTitle[mode]+'</h2><div class="fields">'+f[mode]+'</div><button>保存</button> <button type="button" class="light" data-mode="">取消</button></form>';
}
function admRows(k){
 if(k==='patternStats'){
  const rs=A.patternStats(s).filter(x=>(!patternStart||x.date>=patternStart)&&(!patternEnd||x.date<=patternEnd)&&match(x.date,x.pattern));
  return table(['业务日','版单','打版完成次数','节点完成次数','提交次数','批准次数','退回次数'],rs.map(x=>[x.date,x.pattern,x.cut,x.steps,x.submitted,x.approved,x.returned]));
 }
 const d=A.store(s),qs=[...d.quotes].reverse().filter(x=>match(x.sku,x.id,x.note));
 return '<h2>核价版本</h2>'+table(['编号','商品','版本','日期','工费（元／件）','合计（元／件）','说明'],qs.map(x=>[x.id,x.sku,x.version,x.date,price(x.labor),price(x.total),x.note]))+
 '<h2>核价用料快照</h2>'+table(['核价编号','版本','物料','用量（毫米／件）','损耗（基点）','单价（元／米）','材料成本（元／件）','来源用料与单价记录'],qs.flatMap(x=>x.lines.map(l=>[x.id,x.version,l.material,l.milli,l.waste,price(l.rateCents),price(l.cents),l.bom+' / '+l.rate])))+
 '<h2>已登记物料单价</h2>'+table(['编号','物料','日期','单价（元／米）','备注'],[...d.rates].reverse().filter(x=>match(x.id,x.material,x.note)).map(x=>[x.id,x.material,x.date,price(x.cents),x.note]));
}
let patternStart='',patternEnd='';
function admDraw(k){
 const head='<h1>'+esc(item)+'</h1>',btn=x=>'<button data-mode="'+x+'">'+admTitle[x]+'</button>';
 const writable=!serverMode||role==='admin';
 if(k==='quote'||k==='patternStats'){
  const tabs=k==='quote'?' <div class="top-actions">'+(!A.locked(s)&&(!serverMode||['admin','designer'].includes(role))?btn('ieRate')+' '+btn('ieQuote'):'')+'</div>':'';
  const range=k==='patternStats'?'<div class="fields"><label>起始日<input id="pattern-start" type="date" value="'+esc(patternStart)+'"></label><label>结束日<input id="pattern-end" type="date" value="'+esc(patternEnd)+'"></label></div>':'';
  page.innerHTML=head+'<p class="sub">'+(k==='quote'?'按 BOM 用量、损耗与最近登记的米价计算。各物料成本按分四舍五入，再加工费；保存后旧版本不随米价变化。':'来自已有版单事件。重复提交计次数，不代表新增版单；不估算线下产量。')+'</p>'+tabs+admForm()+'<div class="box">'+range+find()+'<div id="rows">'+admRows(k)+'</div></div>';return;
 }
 if(k==='version'){page.innerHTML=head+'<div class="box"><p>独立演示版本 '+esc(globalThis.erpRelease.version)+'</p><p>'+ (serverMode?'本机 SQLite 测试服务':'离线 HTML，保存于当前浏览器')+'</p><p>本项目版本，与秦丝版本无关。</p></div>';return;}
 if(k==='config'){const c=A.config(s);page.innerHTML=head+'<p class="sub">设置只影响当前工作区的本地打印标题和页脚，不用于分配权限。</p><div class="box">'+table(['工作区名称','页脚'],[[c.name,c.memo]])+'</div>'+(writable&&!A.locked(s)?btn('sysConfig'):'')+admForm();return;}
 if(k==='control'){const c=A.store(s).control;page.innerHTML=head+'<p class="sub">'+(serverMode?'冻结由后台执行，所有角色（含管理员）均不能提交业务写入。管理员可以恢复。':'冻结仅作用于当前浏览器演示，不代表权限控制。')+'</p><div class="box">'+table(['写入状态','变更日','理由'],[[A.locked(s)?'已冻结':'开放',c?.date||'',c?.note||'']])+'</div>'+(writable?btn('sysControl'):'')+admForm()+(serverMode&&role==='admin'?'<section class="box"><h2>操作日志</h2><p>仅当前工作区最近 200 笔已提交操作。旧记录不会补写操作人。</p><button type="button" data-access="audit">查看操作日志</button><div id="audit-rows"></div></section>':'');return;}
 if(k==='integration'){page.innerHTML=head+'<div class="box"><span class="tag">仅本机只读试验</span><p>本机服务需配置独立接口口令。默认只开放 GET /integrations/v1/summary。另行授权后可分页调用 GET /integrations/v1/receipts，只读取本工作区已部分或全部复核的入库单。接口不返回人员、仓库或备注，不能写入。</p><p>未连接秦丝、第三方应用、回调或正式开放平台。</p></div>';return;}
 const docs=s.receipts||[];
 page.innerHTML=head+'<div class="box"><span class="tag">本地打印与虚拟队列 · 未连接云服务</span><p>选择本演示的生产入库单，可预览并按浏览器方式打印或保存 PDF。</p>'+options('生产入库单','printRef',docs.map(d=>[d.id,d.id+' · '+d.sku]))+'<div class="top-actions"><button data-slip="preview">预览选中单据</button> <button data-slip="print">普通打印</button></div><div id="slip-preview"></div></div>'+pqDraw();
}
document.addEventListener('input',e=>{
 if(e.target.id==='pattern-start')patternStart=e.target.value;
 else if(e.target.id==='pattern-end')patternEnd=e.target.value;
 else return;
 document.getElementById('rows').innerHTML=patternStart&&patternEnd&&patternStart>patternEnd?'<p>结束日不能早于起始日。</p>':admRows('patternStats');
});
document.addEventListener('click',e=>{
 const btn=e.target.closest('[data-slip]');if(!btn)return;
 const d=(s.receipts||[]).find(x=>x.id===page.querySelector('[name="printRef"]')?.value);
 if(!d){status('请先选择生产入库单。',true);return;}
 const cfg=A.config(s);
 const slip='<article class="ticket"><h2>'+esc(cfg.name)+' · 生产入库单</h2><p>演示件，不用于正式业务</p>'+table(['入库单','生产单','商品','仓库','计划入库数','已复核数','状态'],[[d.id,d.no,d.sku,d.warehouse,d.qty,d.posted,d.status]])+'<p>'+esc(cfg.memo)+'</p></article>';
 page.querySelector('#slip-preview').innerHTML=slip;
 if(btn.dataset.slip==='print'){document.getElementById('printout').innerHTML=slip;window.print();}
});
