const D=globalThis.erpResearch;
const rdLabels={rdPlan:'新增企划',rdDesign:'新增设计款',rdPattern:'新增版单',rdStep:'完成下一节点',rdSubmit:'提交版单审批',rdDecide:'审批版单',rdRequest:'登记打样需求',rdSample:'样衣入库',rdPick:'挑中样衣',rdLoan:'样衣借出',rdReturn:'样衣归还',rdCount:'登记盘点'};
const rdModes={plan:['rdPlan'],design:['rdDesign'],pattern:['rdPattern','rdStep','rdSubmit','rdDecide'],request:['rdRequest'],stock:['rdSample'],pick:['rdPick'],loan:['rdLoan','rdReturn'],count:['rdCount']};
function rdForm(k){
 if(!rdLabels[k])return '';
 const d=D.store(s), p=E.cfg(s).masters.pattern;
 const pp=xs=>xs.map(x=>[x.code,x.code+' · '+x.name]);
 const samples=xs=>xs.map(x=>[x.code,x.code+' · '+x.color+' '+x.size]);
 const choice=(label,key,xs)=>options(label,key,xs.map(x=>[x,x]));
 const forms={
 rdPlan:inp('企划编号','code')+inp('名称','name')+inp('季节','season')+inp('负责人','owner')+inp('目标日期','due','date'),
 rdDesign:options('所属企划','ref',pp(d.plans))+inp('款号','code')+inp('款式名称','name'),
 rdPattern:options('设计款','ref',dataset('design'))+inp('版单号','code')+inp('版单名称','name'),
 rdStep:options('草稿版单','ref',pp(p.filter(x=>x.status==='草稿'&&x.step<D.steps.length)))+choice('已完成节点','stage',D.steps),
 rdSubmit:options('版单','ref',pp(p.filter(x=>x.step===D.steps.length&&['草稿','退回'].includes(x.status)))),
 rdDecide:options('待审批版单','ref',pp(p.filter(x=>x.status==='待审批')))+choice('审批结果','decision',['批准','退回']),
 rdRequest:options('版单','ref',pp(p))+qty('打样件数','qty',1)+inp('交期','due','date')+inp('负责人','owner'),
 rdSample:options('打样需求','ref',d.requests.map(x=>[x.id,x.id+' · '+x.pattern]))+inp('样衣标签','code')+inp('颜色','color')+inp('尺码','size')+inp('存放位置','location'),
 rdPick:options('可挑样衣','ref',samples(d.samples.filter(x=>x.status==='在库'&&!x.picked))),
 rdLoan:options('可借样衣','ref',samples(d.samples.filter(x=>x.status==='在库')))+inp('借用人（虚构）','borrower')+inp('计划归还','due','date'),
 rdReturn:options('借出记录','ref',d.loans.filter(x=>x.status==='借出').map(x=>[x.id,x.id+' · '+x.sample]))+choice('归还状况','condition',['完好','破损']),
 rdCount:options('待盘样衣','ref',samples(d.samples.filter(x=>x.status!=='借出')))+choice('盘点结果','condition',['在库','缺失'])
 };
 return '<form class="box" data-kind="'+k+'"><h2>'+rdLabels[k]+'</h2><div class="fields">'+forms[k]+'<label>原因或备注<input name="note"></label></div><button>保存演示记录</button> <button type="button" class="light" data-mode="">取消</button></form>';
}
function rdRows(k){
 const d=D.store(s),m=E.cfg(s).masters,g=xs=>xs.filter(searchMatch);
 if(k==='plan'||k==='board')return table(['企划编号','名称','季节','负责人','目标日期','设计款数','已批准版单数'],g(d.plans).map(x=>{const ids=m.design.filter(y=>y.plan===x.code).map(y=>y.code);return [x.code,x.name,x.season,x.owner,x.due,ids.length,m.pattern.filter(y=>ids.includes(y.ref)&&y.status==='已批准').length];}));
 if(k==='design'||k==='progress')return table(['款号','名称','企划','版单总数','待审批','已批准','样衣数量'],g(m.design).map(x=>{const p=m.pattern.filter(y=>y.ref===x.code);return [x.code,x.name,x.plan||'旧版未关联',p.length,p.filter(y=>y.status==='待审批').length,p.filter(y=>y.status==='已批准').length,d.samples.filter(y=>y.design===x.code).length];}));
 if(k==='pattern')return table(['版单号','版单','设计款','已完成节点数','当前状态','修订号'],g(m.pattern).map(x=>[x.code,x.name,x.ref,x.step??'—',x.status||'旧版未纳入审批',x.revision||'—']));
 if(k==='request')return table(['需求号','版单','计划件数','已入库样衣','交期','负责人'],g(d.requests).map(x=>[x.id,x.pattern,x.qty,d.samples.filter(y=>y.request===x.id).length,x.due,x.owner]));
 if(k==='loan')return table(['借还记录','样衣标签','借用人','归还期限','借还状态','实际归还','归还状况'],g(d.loans).map(x=>[x.id,x.sample,x.borrower,x.due,x.status,x.returnDate,x.condition]));
 if(k==='count')return table(['盘点记录','样衣','原状态','盘后状态','日期','原因'],g(d.counts).map(x=>[x.id,x.sample,x.previous,x.result,x.date,x.note]));
 if(k==='report')return table(['版单','动作','节点','审批结果','日期','原因'],g(d.history.filter(x=>['rdStep','rdDecide','rdSubmit'].includes(x.kind))).map(x=>[x.subject,rdLabels[x.kind],x.stage,x.decision,x.date,x.note]));
 return table(['标签','设计款','版单','颜色','尺码','位置','状态','是否已挑中'],g(d.samples).map(x=>[x.code,x.design,x.pattern,x.color,x.size,x.location,x.status,x.picked?'是':'否']));
}
function rdDraw(k){
 const buttons=(rdModes[k]||[]).map(x=>'<button data-mode="'+x+'">'+rdLabels[x]+'</button>').join(' ');
 page.innerHTML='<h1>'+esc(item)+'</h1><p class="sub">此研发与样衣流程仅供独立验收。已借出样衣不参与盘点，破损归还单独隔离。</p>'+(buttons?'<div class="top-actions">'+buttons+'</div>':'')+rdForm(mode)+'<div class="box">'+find()+'<div id="rows">'+rdRows(k)+'</div></div>';
}
