(() => {
const pages={'裁床编菲':'cut','菲票统计':'tickets','生产工序报表':'opreport','次品返修':'repair','工序外发返修':'outrepair'};
const kinds=new Set(['cut','report','repairOpen','repairCheck']);
const store=s=>s.floor||{cuts:[],tickets:[],reports:[],repairs:[],checks:[]};
const Q=globalThis.erpLinks;
const sum=(xs,key)=>xs.reduce((n,x)=>n+x[key],0);
const int=(v,min=0,max=1e8)=>/^\d+$/.test(String(v??''))&&Number.isSafeInteger(Number(v))&&Number(v)>=min&&Number(v)<=max;
const inspections=s=>s.inspections.map((x,i)=>({...x,id:x.id||'LEGACY-QA-'+(i+1)}));
function source(s,kind,ref){return kind==='internal'?inspections(s).find(x=>x.id===ref):Q.store(s).recovery.find(x=>x.id===ref);}
function repairStats(s,id){
 const t=store(s);
 const rec=t.repairs.find(x=>x.id===id);
 const checks=t.checks.filter(x=>x.ref===id);
 const pass=sum(checks,'good'),fail=sum(checks,'bad');
 return rec?{pass,fail,left:rec.qty-pass-fail}:null;
}
function update(s,a){
 if(!a.id||!kinds.has(a.kind))throw Error('无有效动作编号');
 if(s.actions.includes(a.id))return s;
 const next=JSON.parse(JSON.stringify(s));next.floor=store(next);const t=next.floor;
 const common={id:'SF-'+a.id,date:a.date,note:a.note||''};
 if(a.kind==='cut'){
  const o=next.orders.find(o=>o.no===a.no);
  if(!o||!a.bed?.trim()||!a.color?.trim()||!a.size?.trim()||!int(a.qty,1)||!int(a.bundle,1))throw Error('裁床必须关联生产单，并填写床次、颜色、尺码和数量');
  if(t.cuts.some(c=>c.no===o.no&&c.bed===a.bed&&c.color===a.color&&c.size===a.size))throw Error('同一床次、颜色和尺码已编菲');
  if(sum(t.cuts.filter(c=>c.no===o.no),'qty')+Number(a.qty)>o.planned)throw Error('累计编菲数不能超过生产计划数');
  if(Math.ceil(Number(a.qty)/Number(a.bundle))>300)throw Error('每次最多生成 300 张菲票');
  const c={...common,no:o.no,sku:o.sku,bed:a.bed,color:a.color,size:a.size,qty:Number(a.qty),bundle:Number(a.bundle)};
  t.cuts.push(c);
  for(let left=c.qty,index=1;left>0;index++){const qty=Math.min(left,c.bundle);t.tickets.push({id:c.id+'-'+String(index).padStart(3,'0'),cut:c.id,no:c.no,sku:c.sku,bed:c.bed,color:c.color,size:c.size,qty,date:a.date});left-=qty;}
 }else if(a.kind==='report'){
  const tk=t.tickets.find(x=>x.id===a.ref);
  if(!tk||!a.stage?.trim()||!a.worker?.trim()||!int(a.qty,1))throw Error('报工须关联菲票，填写工序、演示工号及件数');
  if(sum(t.reports.filter(x=>x.ref===tk.id&&x.stage===a.stage),'qty')+Number(a.qty)>tk.qty)throw Error('同一菲票同一工序累计不能超过该票数量');
  t.reports.push({...common,ref:tk.id,no:tk.no,stage:a.stage,worker:a.worker,qty:Number(a.qty)});
 }else if(a.kind==='repairOpen'){
  const origin=a.origin;
  if(!['internal','outsourced'].includes(origin)||!int(a.qty,1)||!a.note?.trim())throw Error('返修单需填写来源、数量和原因');
  const src=source(next,origin,a.ref);
  if(!src||sum(t.repairs.filter(x=>x.origin===origin&&x.source===a.ref),'qty')+Number(a.qty)>src.bad)throw Error('返修登记量不能超过来源的不合格余量');
  t.repairs.push({...common,origin,source:src.id,no:src.no,qty:Number(a.qty)});
 }else{
  const r=t.repairs.find(x=>x.id===a.ref);
  if(!r||r.origin!==a.origin||!int(a.good)||!int(a.bad)||Number(a.good)+Number(a.bad)<1||Number(a.good)+Number(a.bad)>repairStats(next,r.id).left||(Number(a.bad)>0&&!a.note?.trim()))throw Error('复检数量须为有效整数，不得超过待检量；仍不合格时须说明');
  const o=next.orders.find(x=>x.no===r.no);
  if(r.origin==='internal'){
   if(!o||Number(a.good)>o.bad)throw Error('生产单没有足够的不合格数可转回');
   o.good+=Number(a.good);o.bad-=Number(a.good);
  }
  t.checks.push({...common,origin:r.origin,ref:r.id,no:r.no,good:Number(a.good),bad:Number(a.bad)});
 }
 next.actions.push(a.id);return next;
}
globalThis.erpFloor={pages,kinds,store,inspections,repairStats,update};
})();
