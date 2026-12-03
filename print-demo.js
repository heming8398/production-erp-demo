(() => {
const kinds=new Set(['pqEnqueue','pqClaim','pqFinish','pqRetry','pqCancel']);
const limit=3;
const states={queued:'待处理',running:'模拟处理中',failed:'模拟失败',completed:'已模拟完成',canceled:'已取消'};
const jobs=s=>s.printDemo||[];
const active=new Set(['queued','running','failed']);
const reason=x=>typeof x==='string'&&x.trim().length>0&&x.length<=200;
function apply(s,a){
 if(!a.id||!kinds.has(a.kind))throw Error('缺少打印任务操作编号');
 if(s.actions.includes(a.id))return s;
 const admin=globalThis.erpAdmin;
 if(admin.locked(s))throw Error('工作区已冻结写入');
 const next=JSON.parse(JSON.stringify(s));next.printDemo=jobs(next);let j;
 if(a.kind==='pqEnqueue'){
  const d=(next.receipts||[]).find(x=>x.id===a.ref&&['部分复核','已复核'].includes(x.status)&&x.posted>0);
  if(!d)throw Error('只能选择已复核入库量大于零的单据');
  if(next.printDemo.some(x=>x.doc.id===d.id&&active.has(x.status)))throw Error('该入库单已有未结任务，先完成、重试或取消');
  if(!/^[1-5]$/.test(String(a.qty??'')))throw Error('模拟份数为 1 至 5');
  const c=admin.config(s);
  j={id:'PQ-'+a.id,status:'queued',copies:Number(a.qty),attempts:0,history:[],
   doc:{id:d.id,no:d.no,sku:d.sku,warehouse:d.warehouse,qty:d.qty,posted:d.posted,status:d.status,name:c.name,memo:c.memo}};
  next.printDemo.push(j);
 }else{
  j=next.printDemo.find(x=>x.id===a.ref);
  if(!j)throw Error('本工作区未找到模拟打印任务');
  const live=(next.receipts||[]).find(x=>x.id===j.doc.id);
  const eligible=live&&['部分复核','已复核'].includes(live.status)&&live.posted>=j.doc.posted;
  if((a.kind==='pqClaim'||a.kind==='pqRetry'||(a.kind==='pqFinish'&&a.decision==='模拟成功'))&&!eligible)throw Error('来源入库单已撤销或复核量不足，不能继续模拟打印');
  if(a.kind==='pqClaim'){
   if(j.status!=='queued'||j.attempts>=limit)throw Error('只能领取待处理且未到次数上限的任务');
   j.attempts++;
   j.status='running';
  }else if(a.kind==='pqFinish'){
   if(j.status!=='running'||!['模拟成功','模拟失败'].includes(a.decision))throw Error('只有模拟处理中的任务可以登记结果');
   if(a.decision==='模拟失败'&&!reason(a.note))throw Error('请填写模拟失败原因');
   j.status=a.decision==='模拟失败'?'failed':'completed';
  }else if(a.kind==='pqRetry'){
   if(j.status!=='failed'||j.attempts>=limit)throw Error('只有未达到重试上限的失败任务才能重新排队');
   j.status='queued';
  }else {
   if(!['queued','failed'].includes(j.status)||!reason(a.note))throw Error('只能取消待处理或失败的任务，并填写取消原因');
   j.status='canceled';
  }
 }
 j.history.push({id:a.id,date:a.date,status:j.status,attempt:j.attempts,note:reason(a.note)?a.note:''});
 next.actions.push(a.id);
 return next;
}
globalThis.erpPrintDemo={jobs,kinds,apply,states,limit};
})();
