const G=globalThis.erpLedger;
const gTitles={finAdvance:'新增预支草稿',finExpense:'新增报销草稿',finStaffPaid:'新增代付草稿',finSubmit:'提交财务审批',finDecision:'财务审批',finSettle:'登记模拟核销',finRefund:'登记预支退回',finReverse:'登记冲销'};
const curMap={vendor:'vendor',advance:'advance',expense:'expense',staffpaid:'staffpaid'};
const cfmt=n=>(n/100).toFixed(2);
function gForm(view,k){
 if(view==='vendor'&&k==='reconcile')return linksForm('reconcile');
 if(!gTitles[k])return '';
 const docs=G.all(s),rt=curMap[view];
 const opt=(label,key,rows)=>options(label,key,rows);
 const exact=(label,xs)=>opt(label,'ref',xs.map(x=>[x.id,x.id+' · '+x.party]));
 const filtered=rt?docs.filter(x=>x.type===rt):docs;
 const basic=inp('经办人（虚构）','party')+qty('金额（分）','cents',1)+inp('用途','memo')+inp('虚构凭证号','proof');
 const fields={
 finAdvance:basic,finExpense:basic+options('关联预支单','ref',docs.filter(x=>x.type==='advance'&&G.state(s,x)==='已批准'&&G.total(s,x.id)>0).map(x=>[x.id,x.id+' · '+x.party]),true),finStaffPaid:basic,
 finSubmit:exact('待提交单据',filtered.filter(x=>['草稿','退回'].includes(G.state(s,x)))),
 finDecision:exact('待审批单据',filtered.filter(x=>G.state(s,x)==='待审批'))+opt('审批结果','decision',[['批准','批准'],['退回','退回']]),
 finSettle:exact('待核销单据',docs.filter(x=>G.state(s,x)==='已批准'&&G.budget(s,x)>0))+qty('本次核销（分）','cents',1)+inp('虚构凭证号','proof'),
 finRefund:exact('预支单',docs.filter(x=>x.type==='advance'&&G.remaining(s,x.id)>0))+qty('本次归还（分）','cents',1)+inp('虚构凭证号','proof'),
 finReverse:opt('待冲销流水','ref',G.db(s).entries.filter(x=>!x.reverses&&['现金核销','预支退回'].includes(x.type)&&!G.db(s).entries.some(z=>z.reverses===x.id)).map(x=>[x.id,x.id+' · '+x.type+' ¥'+cfmt(x.cents)]))
 };
 return '<form class="box" data-kind="'+k+'"><h2>'+gTitles[k]+'</h2><div class="fields">'+fields[k]+'<label>原因或备注<input name="note"></label></div><button>保存演示记录</button> <button type="button" class="light" data-mode="">取消</button></form>';
}
function gRows(view){
 if(view==='ledger')return table(['流水','来源单据','类型','金额（元）','冲销原流水','记账日期','原因'],G.db(s).entries.filter(searchMatch).map(x=>[x.id,x.ref,x.type,cfmt(x.cents),x.reverses||'',x.date,x.note]));
 const t=curMap[view],types={vendor:'供应商对账',advance:'预支',expense:'报销',staffpaid:'员工代付'};
 return table(['单据','类别','往来方','凭证或来源','金额','已核销','已抵预支','剩余应核销','剩余预支','状态'],
 G.all(s).filter(x=>(!t||x.type===t)&&match(x.id,x.party,x.no,types[x.type],G.status(s,x))).map(x=>[x.id,types[x.type],x.party,x.proof||x.source,cfmt(x.amount),cfmt(G.total(s,x.id)),cfmt(G.offset(s,x)),cfmt(G.budget(s,x)),x.type==='advance'?cfmt(G.remaining(s,x.id)):'',G.status(s,x)]));
}
function gDraw(view){
 const models={vendor:['finSubmit','finDecision'],settlement:['finSubmit','finDecision','finSettle','finRefund'],ledger:['finReverse'],advance:['finAdvance','finSubmit','finDecision','finRefund'],expense:['finExpense','finSubmit','finDecision'],staffpaid:['finStaffPaid','finSubmit','finDecision']};
 const button=(view==='vendor'?'<button data-mode="reconcile">新增供应商对账草稿</button> ':'')+(models[view]||[]).map(k=>'<button data-mode="'+k+'">'+gTitles[k]+'</button>').join(' ');
 page.innerHTML='<h1>'+esc(item)+'</h1><p class="sub">独立虚构账本，只登记演示流水，不连银行、不代付、不进行真实过账。供应商草稿来自已录入的外发回收凭证。</p><div class="top-actions">'+button+'</div>'+gForm(view,mode)+'<div class="box">'+find()+'<div id="rows">'+gRows(view)+'</div></div>';
}
