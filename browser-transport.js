const access=document.getElementById('access');
function status(text,bad=false){note.className=bad?'error':'';note.textContent=text;}
function sessionBox(){
 if(!serverMode)return;
 menu.hidden=!role;
 access.innerHTML=role?'<div class="box top-actions"><span>本机数据库 · '+esc(workspace)+' · '+esc(({printoperator:'虚拟打印操作员',financeReviewer:'财务审批',cashier:'测试出纳',designer:'研发',reviewer:'审批',samplekeeper:'样衣管理',operator:'报工',finance:'财务验收',admin:'管理员',planner:'计划',quality:'质检',warehouse:'仓库',buyer:'采购',reader:'只读'}[role]||role))+(actor?' · '+esc(actor):' · 共用岗位口令')+'</span><button class="light" type="button" data-access="refresh">刷新数据</button><button class="light" type="button" data-access="logout">退出本机测试</button></div>':
 '<form id="api-login" class="box"><h1>连接本机测试后台</h1><p class="sub">输入此测试后台配置的个人或角色口令。不要使用原系统账号或真实密码；口令只留在当前页面内存。</p><label>测试口令<input name="key" type="password" required autocomplete="off"></label><button>连接</button></form>';
}
async function request(url,body){
 const headers={authorization:'Bearer '+credential};
 if(body)headers['content-type']='application/json';
 const r=await fetch(url,{method:body?'POST':'GET',headers,body:body?JSON.stringify(body):undefined,cache:'no-store'});
 const data=await r.json();if(!r.ok){const e=Error(data.error||'后台请求失败');e.http=r.status;throw e;}return data;
}
async function refresh(){
 const d=await request('/state');s=d.state;revision=d.version;
}
function clearSession(){
 credential='';role='';workspace='';actor='';revision=0;s=M.sample();group=-1;item='工作台';mode='';query='';patternStart='';patternEnd='';document.getElementById('printout').replaceChildren();var _ug=document.getElementById('upg-strip');if(_ug)_ug.remove();if(typeof trialEnd!=='undefined'){trialEnd='';tenantPlan='';}sessionBox();draw();
}
document.addEventListener('click',async e=>{
 const hit=e.target.closest('[data-access]');if(!hit||loading)return;
 if(hit.dataset.access==='logout'){clearSession();status('已退出本机测试');return;}
 loading=true;
 try{
  if(hit.dataset.access==='audit'){
   const d=await request('/audit'),target=page.querySelector('#audit-rows');
   if(target){target.innerHTML=table(['操作编号','操作账号','岗位','动作','提交时间（UTC）','版本'],d.entries.map(x=>[x.id,x.actor||'未标个人账号',x.role,x.kind,x.stamp,x.version]));status('已读取当前工作区操作日志');}
  }else{await refresh();draw();status('已更新到数据库的最新状态');}
 }
 catch(err){if(err.http===401)clearSession();status(err.message,true);}
 finally{loading=false;}
});
document.addEventListener('submit',async e=>{
 if(e.target.id==='api-login'){
  e.preventDefault();if(loading)return;loading=true;
  credential=String(new FormData(e.target).get('key')||'');e.target.reset();
  try{const d=await request('/session');await refresh();role=d.role;workspace=d.workspace;actor=d.actor||'';sessionBox();nav();draw();status('已连接本机测试数据库');}
  catch(err){clearSession();status(err.message,true);}
  finally{loading=false;}return;
 }
 if(!e.target.matches('form[data-kind]'))return;
 e.preventDefault();if(loading)return;loading=true;
 const v=Object.fromEntries(new FormData(e.target));for(const k of Object.keys(v))v[k]=v[k].trim();
 const id=Date.now().toString(36)+'-'+Math.random().toString(36).slice(2,10);const k=e.target.dataset.kind;
 const operation={...v,id,kind:k,date:new Date().toISOString().slice(0,10)};
 if(e.target.dataset.type)operation.type=e.target.dataset.type;
 const button=e.target.querySelector('button');if(button)button.disabled=true;
 let committed=false;
 try{
  if(serverMode){await request('/actions',{version:revision,action:operation});committed=true;await refresh();}
  else{if(A.locked(get())&&k!=='sysControl')throw Error('工作区已冻结写入');const next=P.kinds.has(k)?P.apply(get(),operation):A.kinds.has(k)?A.apply(get(),operation):['master','flow'].includes(k)?E.update(get(),operation):L.kinds.has(k)?L.update(get(),operation):F.kinds.has(k)?F.update(get(),operation):D.kinds.has(k)?D.change(get(),operation):G.kinds.has(k)?G.apply(get(),operation):H.kinds.has(k)?H.apply(get(),operation):M.apply(get(),operation);localStorage.setItem(K,JSON.stringify(next));s=next;}
  mode='';draw();status(serverMode?'已保存到本机测试数据库':'已保存演示记录');
 }catch(err){
  if(committed){mode='';draw();status('后台已保存，但刷新失败；请刷新数据，不要重复录入。',true);}
  else if(err.http===409){try{await refresh();mode='';draw();status('数据已改变，已刷新；请重新核对后再录入。',true);}catch(e2){status(e2.message,true);}}
  else if(err.http===401){clearSession();status('测试口令无效或已更换，请重新连接。',true);}
  else status(err.message,true);
 }finally{loading=false;if(button)button.disabled=false;}
});
// —— 试用自举：URL 带 ?key= 令牌直接进入系统，并显示升级入口 ——
var trialEnd='',tenantPlan='',tenantName='';
(function bootFromKey(){
 let uk='';
 try{uk=new URL(location.href).searchParams.get('key')||'';}catch(e){}
 if(!uk)return;
 credential=uk;
 try{history.replaceState(null,'','/demo');}catch(e){}
 request('/session').then(async function(d){
  role=d.role;workspace=d.workspace;actor=d.actor||'';trialEnd=d.trial_end||'';tenantPlan=d.plan||'';tenantName=d.tenant||'';
  await refresh();sessionBox();nav();draw();upgradeStrip();relabelBar();
 }).catch(function(e){credential='';status(e.message,true);});
})();
function upgradeStrip(){
 const host=document.getElementById('access');
 if(!host)return;
 const old=document.getElementById('upg-strip');
 if(old)old.remove();
 if(!serverMode||!role||tenantPlan==='paid'||!trialEnd)return;
 const days=Math.max(0,Math.ceil((new Date(trialEnd+'T23:59:59')-Date.now())/864e5));
 const box=document.createElement('div');
 box.id='upg-strip';box.className='upg-strip';
 box.innerHTML='<span>当前为 <b>试用版</b> · 有效期至 '+esc(trialEnd)+' · 剩余 <b>'+days+'</b> 天</span>'+
  '<a href="/upgrade.html?key='+encodeURIComponent(credential)+'">升级为正式版 →</a>';
 host.insertBefore(box,host.firstChild);
}
function relabelBar(){
 if(!tenantPlan)return;
 const host=document.getElementById('access');if(!host)return;
 const b=host.querySelector('[data-access=logout]');if(b)b.textContent='退出登录';
 const sp=host.querySelector('.top-actions span');
 if(sp){let t=String(sp.textContent).replace('本机数据库','企业库');if(tenantName)t=t.replace(workspace,tenantName);sp.textContent=t;}
}
