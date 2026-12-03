(() => {
const pages={'商品企划':'plan','企划看板':'board','设计款管理':'design','版单管理':'pattern','款式进度看板':'progress','打样需求':'request','样衣挑款':'pick','样衣借还':'loan','样衣借还(新)':'loan','样衣盘点':'count','样衣盘点(新)':'count','样衣库存(新)':'stock','版单工序报表':'report'};
const kinds=new Set(['rdPlan','rdDesign','rdPattern','rdStep','rdSubmit','rdDecide','rdRequest','rdSample','rdPick','rdLoan','rdReturn','rdCount']);
const E=globalThis.erpExtra;
const store=s=>s.research||{plans:[],requests:[],samples:[],loans:[],counts:[],history:[]};
const required=x=>typeof x==='string'&&x.trim()!=='';
const positive=x=>/^\d+$/.test(String(x??''))&&Number.isSafeInteger(Number(x))&&Number(x)>0&&Number(x)<=100000;
const date=x=>{if(!/^\d{4}-\d{2}-\d{2}$/.test(x||''))return false;const n=new Date(x+'T00:00:00Z');return Number.isFinite(+n)&&n.toISOString().slice(0,10)===x;};
const steps=['打版','样衣制作','审版准备'];
function change(s,a){
 if(!a.id||!kinds.has(a.kind))throw Error('缺少操作编号或未知动作');
 if(s.actions.includes(a.id))return s;
 const next=JSON.parse(JSON.stringify(s));next.ext=E.cfg(next);next.research=store(next);
 const d=next.research, masters=next.ext.masters;
 const document={id:'RD-'+a.id,date:a.date,note:a.note||''};
 let subject=a.ref||a.code;
 switch(a.kind){
 case 'rdPlan':
  if(!required(a.code)||!required(a.name)||!required(a.season)||!required(a.owner)||!date(a.due)||d.plans.some(x=>x.code===a.code))throw Error('企划编号须唯一，并填写名称、季节、负责人和日期');
  d.plans.push({...document,code:a.code,name:a.name,season:a.season,owner:a.owner,due:a.due});break;
 case 'rdDesign':
  if(!required(a.code)||!required(a.name)||!d.plans.some(x=>x.code===a.ref)||masters.design.some(x=>x.code===a.code))throw Error('设计款须关联企划，款号须唯一');
  masters.design.push({code:a.code,name:a.name,plan:a.ref,note:a.note||''});break;
 case 'rdPattern':
  if(!required(a.code)||!required(a.name)||!masters.design.some(x=>x.code===a.ref)||masters.pattern.some(x=>x.code===a.code))throw Error('版单须关联设计款，版单号须唯一');
  masters.pattern.push({code:a.code,name:a.name,ref:a.ref,step:0,status:'草稿',revision:1,note:a.note||''});break;
 case 'rdStep': {
  const p=masters.pattern.find(x=>x.code===a.ref&&x.status==='草稿');
  if(!p||p.step===undefined||p.step>=steps.length||a.stage!==steps[p.step])throw Error('只能按顺序推进草稿版单的下一节点');
  p.step++;break;
 }
 case 'rdSubmit': {
  const p=masters.pattern.find(x=>x.code===a.ref);
  if(!p||p.step!==steps.length||!(p.status==='草稿'||p.status==='退回'))throw Error('完成全部节点的草稿或退回版单才可提交审批');
  if(p.status==='退回'){if(!required(a.note))throw Error('退回后重新提交须说明修订内容');p.revision++;}
  p.status='待审批';break;
 }
 case 'rdDecide':{
  const p=masters.pattern.find(x=>x.code===a.ref);
  if(!p||p.status!=='待审批'||!['批准','退回'].includes(a.decision)||(a.decision==='退回'&&!required(a.note)))throw Error('只能审批待审批版单，退回必须填写原因');
  p.status=a.decision==='批准'?'已批准':'退回';break;
 }
 case 'rdRequest':
  if(!masters.pattern.some(x=>x.code===a.ref)||!positive(a.qty)||!date(a.due)||!required(a.owner))throw Error('打样需求须填版单、数量、交期和负责人');
  d.requests.push({...document,pattern:a.ref,qty:Number(a.qty),due:a.due,owner:a.owner});subject=document.id;break;
 case 'rdSample':{
  const r=d.requests.find(x=>x.id===a.ref);
  if(!r||!required(a.code)||!required(a.color)||!required(a.size)||!required(a.location)||d.samples.some(x=>x.code===a.code))throw Error('样衣须关联打样需求，并使用唯一标签、颜色、尺码和位置');
  const p=masters.pattern.find(x=>x.code===r.pattern);
  if(p?.status!=='已批准')throw Error('版单未批准，不能登记样衣入库');
  if(d.samples.filter(x=>x.request===r.id).length>=r.qty)throw Error('本需求样衣已全部登记');
  d.samples.push({...document,code:a.code,design:p.ref,pattern:p.code,request:r.id,color:a.color,size:a.size,location:a.location,status:'在库',picked:false});break;
 }
 case 'rdPick':{
  const x=d.samples.find(x=>x.code===a.ref);
  if(!x||x.status!=='在库'||x.picked)throw Error('只有未挑中的在库样衣可以挑款');
  x.picked=true;break;
 }
 case 'rdLoan':{
  const x=d.samples.find(x=>x.code===a.ref);
  if(!x||x.status!=='在库'||!required(a.borrower)||!date(a.due)||a.due<a.date)throw Error('只有在库样衣可出借，并填写借用人和有效归还日期');
  d.loans.push({...document,sample:x.code,borrower:a.borrower,due:a.due,status:'借出'});x.status='借出';subject=x.code;break;
 }
 case 'rdReturn':{
  const l=d.loans.find(x=>x.id===a.ref);
  if(!l||l.status!=='借出'||!['完好','破损'].includes(a.condition)||(a.condition==='破损'&&!required(a.note)))throw Error('只可归还已借出样衣；破损请注明原因');
  const x=d.samples.find(s=>s.code===l.sample);
  if(!x||x.status!=='借出')throw Error('样衣状态与借出单不一致');
  x.status=a.condition==='破损'?'隔离':'在库';l.status='已归还';l.returnDate=a.date;l.condition=a.condition;subject=x.code;break;
 }
 case 'rdCount':{
  const x=d.samples.find(x=>x.code===a.ref);
  if(!x||x.status==='借出'||!['在库','缺失'].includes(a.condition)||!required(a.note))throw Error('借出样衣不可盘点；请填写盘点结果和说明');
  const prev=x.status;
  if(a.condition==='缺失'){
   if(x.status==='缺失')throw Error('样衣已登记缺失');
   x.beforeMissing=x.status;x.status='缺失';
  }else if(x.status==='缺失'){x.status=x.beforeMissing||'在库';delete x.beforeMissing;}
  d.counts.push({...document,sample:x.code,previous:prev,result:x.status});break;
 }
 }
 d.history.push({...document,kind:a.kind,subject,stage:a.stage||'',decision:a.decision||''});next.actions.push(a.id);return next;
}
globalThis.erpResearch={pages,kinds,store,steps,change};
})();
