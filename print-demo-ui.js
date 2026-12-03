const P=globalThis.erpPrintDemo;
const pqLabels={pqEnqueue:'创建模拟任务',pqClaim:'领取模拟任务',pqFinish:'登记模拟结果',pqRetry:'重新排队',pqCancel:'取消任务'};
function pqDraw(){
 const jobs=P.jobs(s), from=[...(s.receipts||[])].filter(x=>['部分复核','已复核'].includes(x.status)&&x.posted>0);
 const states={pqClaim:['queued'],pqFinish:['running'],pqRetry:['failed'],pqCancel:['failed','queued']};
 const source=(name,rows)=>options(name,'ref',rows.map(x=>[x.id,x.id+' · '+(x.doc?.id||x.sku)]));
 const buttons=A.locked(s)?[]:Object.keys(pqLabels).filter(k=>!serverMode||role==='admin'||(['pqEnqueue','pqRetry','pqCancel'].includes(k)?role==='warehouse':role==='printoperator'));
 const selected=buttons.includes(mode);
 let form='';
 if(selected){
  const fields=mode==='pqEnqueue'?source('已复核入库单',from)+qty('模拟份数（1 至 5）','qty',1):
   source('模拟任务',jobs.filter(x=>states[mode].includes(x.status)&&(mode!=='pqRetry'||x.attempts<P.limit)))+
   (mode==='pqFinish'?options('模拟结果','decision',[['模拟成功','模拟成功'],['模拟失败','模拟失败']])+'<label>失败原因（失败时必填）<input name="note" maxlength="200"></label>':mode==='pqCancel'?inp('取消原因','note'):'');
  form='<form class="box" data-kind="'+mode+'"><h3>'+pqLabels[mode]+'</h3><div class="fields">'+fields+'</div><button>保存模拟任务</button> <button type="button" class="light" data-mode="">取消</button></form>';
 }
 return '<section class="box"><h2>虚拟打印机任务</h2><p>手动领取和记录模拟结果，不发送到真实设备。入队时保存单据快照，每个任务最多处理 3 次。</p><div class="top-actions">'+buttons.map(k=>'<button type="button" data-mode="'+k+'">'+pqLabels[k]+'</button>').join(' ')+'</div>'+form+
 table(['任务','来源入库单','商品','仓库','入队复核量','份数','当前状态','已处理次数','最后原因'],[...jobs].reverse().map(j=>[j.id,j.doc.id,j.doc.sku,j.doc.warehouse,j.doc.posted,j.copies,P.states[j.status],j.attempts,j.history.at(-1)?.note||'']))+
 '<h3>处理记录</h3>'+table(['任务','操作编号','业务日','状态','尝试次数','原因'],[...jobs].reverse().flatMap(j=>[...j.history].reverse().map(h=>[j.id,h.id,h.date,P.states[h.status],h.attempt,h.note])))+'</section>';
}
