(() => {
const pages={'IE核价表':'quote','纸样统计':'patternStats','系统配置':'config','系统控制':'control','版本信息':'version'};
const partial={'单据云打印':'print','开放平台':'integration'};
const kinds=new Set(['ieRate','ieQuote','sysConfig','sysControl']);
const E=globalThis.erpExtra,L=globalThis.erpLinks,D=globalThis.erpResearch;
const store=s=>s.management||{rates:[],quotes:[],config:null,control:null};
const config=s=>store(s).config||{name:'生产 ERP 独立演示',memo:''};
const locked=s=>Boolean(store(s).control?.frozen);
const int=x=>/^\d{1,9}$/.test(String(x??''))&&Number(x)<=100000000;
const need=(x,max=120)=>typeof x==='string'&&x.trim()!==''&&x.length<=max;
function patternStats(s){
 const rows=new Map();
 for(const e of D.store(s).history){
  if(!['rdStep','rdSubmit','rdDecide'].includes(e.kind)||!e.date)continue;
  const key=JSON.stringify([e.date,e.subject]);
  if(!rows.has(key))rows.set(key,{date:e.date,pattern:e.subject,cut:0,steps:0,submitted:0,approved:0,returned:0});
  const r=rows.get(key);
  if(e.kind==='rdStep'){r.steps++;if(e.stage==='打版')r.cut++;}
  if(e.kind==='rdSubmit')r.submitted++;
  if(e.kind==='rdDecide'&&e.decision==='批准')r.approved++;
  if(e.kind==='rdDecide'&&e.decision==='退回')r.returned++;
 }
 return [...rows.values()].sort((a,b)=>b.date.localeCompare(a.date)||a.pattern.localeCompare(b.pattern,'zh-CN'));
}
function apply(s,a){
 if(!a.id||!kinds.has(a.kind))throw Error('缺少操作编号或业务类型');
 if(s.actions.includes(a.id))return s;
 if(locked(s)&&a.kind!=='sysControl')throw Error('工作区已冻结写入');
 const next=JSON.parse(JSON.stringify(s));next.management=store(next);const p=next.management;
 const base={id:'MG-'+a.id,date:a.date,note:a.note||''};
 if(a.kind==='ieRate'){
  const x=E.master(s,'material',a.material);
  if(x?.unit!=='米'||!int(a.cents))throw Error('须选择单位为米的面料，填写非负整数分／米');
  p.rates.push({...base,material:x.code,unit:x.unit,cents:Number(a.cents)});
 }else if(a.kind==='ieQuote'){
  if(!E.master(s,'goods',a.sku)||!int(a.cents)||!need(a.note,250))throw Error('须选择商品，填写整数工费（分／件）及核价说明');
  const bom=L.store(s).bom.filter(x=>x.sku===a.sku);
  if(!bom.length)throw Error('先在用料中心建立该商品的 BOM');
  const lines=bom.map(x=>{
   const r=p.rates.findLast(r=>r.material===x.material);
   if(!r)throw Error('缺少物料单价：'+x.material);
   const denominator=1000n*10000n;
   const cents=Number((BigInt(x.milli)*BigInt(10000+x.waste)*BigInt(r.cents)+denominator/2n)/denominator);
   return {bom:x.id,rate:r.id,material:x.material,unit:r.unit,milli:x.milli,waste:x.waste,rateCents:r.cents,cents};
  });
  const labor=Number(a.cents),total=lines.reduce((u,x)=>u+x.cents,labor);
  if(!Number.isSafeInteger(total))throw Error('成本超出安全范围');
  const version=(p.quotes.findLast(x=>x.sku===a.sku)?.version||0)+1;
  p.quotes.push({...base,sku:a.sku,version,lines,labor,total});
 }else if(a.kind==='sysConfig'){
  if(!need(a.name,60)||typeof a.memo!=='string'||a.memo.length>120)throw Error('工作区名称必填且最多 60 字；打印页脚最多 120 字');
  p.config={...base,name:a.name,memo:a.memo};
 }else {
  if(!['冻结','恢复'].includes(a.decision)||!need(a.note)||locked(s)===(a.decision==='冻结'))throw Error('请选择与当前互补的状态，并填写操作理由');
  p.control={...base,frozen:a.decision==='冻结'};
 }
 next.actions.push(a.id);return next;
}
globalThis.erpAdmin={pages,partial,kinds,store,config,locked,apply,patternStats};
})();
