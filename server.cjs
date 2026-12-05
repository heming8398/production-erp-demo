'use strict';
const http=require('node:http');
const fs=require('node:fs');
const path=require('node:path');
const crypto=require('node:crypto');
const Integration=require('./integrations.cjs');
const {DatabaseSync}=require('node:sqlite');
const {createPlatform,ROLES,ROLE_NAMES,MODULES,MODULE_KEYS,ALL_MODULES,TRIAL_DAYS}=require('./platform.cjs');
require('./model.js');require('./extended.js');require('./production-links.js');require('./shopfloor.js');require('./research.js');require('./ledger.js');require('./logistics.js');require('./admin.js');require('./print-demo.js');
const {erpModel:M,erpExtra:E,erpLinks:L,erpFloor:F,erpResearch:D,erpLedger:G,erpLogistics:H,erpAdmin:A,erpPrintDemo:P}=globalThis;
const allowed=new Map([
 ['planner',new Set(['order','progress','plan','schedule','design','pattern','bom','outsource','cut','lgRequest','lgConvert'])],
 ['quality',new Set(['inspect','repairOpen','repairCheck'])],['operator',new Set(['report'])],
 ['printoperator',new Set(['pqClaim','pqFinish'])],
 ['warehouse',new Set(['pqEnqueue','pqRetry','pqCancel','draft','submit','review','revoke','recovery','lgShip','lgReturn','lgDefect','lgConfirm','lgIssue','lgRecall',...Object.values(E.flowPages).filter(x=>!['plan','schedule','po'].includes(x))])],
 ['buyer',new Set(['po','supplier','material','lgNotice'])],
 ['designer',new Set(['rdPlan','rdDesign','rdPattern','rdStep','rdSubmit','rdRequest','ieRate','ieQuote'])],['reviewer',new Set(['rdDecide'])],['samplekeeper',new Set(['rdSample','rdPick','rdLoan','rdReturn','rdCount'])],['reader',new Set()],['finance',new Set(['reconcile','piece','finSubmit','finAdvance','finExpense','finStaffPaid'])],['financeReviewer',new Set(['finDecision'])],['cashier',new Set(['finSettle','finRefund','finReverse'])]
]);
const isId=x=>typeof x==='string'&&/^[A-Za-z0-9_.:-]{1,100}$/.test(x);
const strings=new Set(['id','kind','type','no','sku','factory','due','stage','date','note','ref','warehouse','to','owner','code','name','unit','supplier','material','worker','bed','color','size','origin','season','decision','location','borrower','condition','party','proof','memo','production']);
const numbers=new Set(['qty','good','bad','cents','milli','waste','bundle']);
const core=new Set(['order','progress','inspect','draft','submit','review','revoke']);
const send=(res,n,obj)=>{const body=JSON.stringify(obj);res.writeHead(n,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});res.end(body);};
const object=x=>x&&typeof x==='object'&&!Array.isArray(x);
function secretMap(tokens,users,digest){
 if(tokens!==undefined&&users!==undefined)throw Error('Choose either named users or shared role tokens for each workspace');
 const named=users!==undefined, config=named?users:tokens;
 if(!object(config))throw Error('Configure a workspace token or user map before starting the API');
 const entries=Object.entries(config);
 if(!entries.length||entries.length>100)throw Error('Configure between one and 100 demo credentials per workspace');
 return entries.map(([id,value])=>{
  let role=id,secret=value,actor=null;
  if(named){
   if(!/^[a-z][a-z0-9._-]{0,49}$/.test(id)||!object(value)||Object.keys(value).some(k=>!['role','token'].includes(k)))throw Error('Invalid named user configuration');
   role=value.role;secret=value.token;actor=id;
  }
  if(role!=='admin'&&!allowed.has(role))throw Error('Unknown role');
  if(typeof secret!=='string'||secret.length<4||secret.length>512||!/^[!-~]+$/.test(secret))throw Error('Credential must contain 4 to 512 printable non-space characters');
  return {role,actor,hash:digest(secret)};
 });
}
function validate(a){
 if(!a||Array.isArray(a)||typeof a!=='object'||!isId(a.id)||typeof a.kind!=='string')throw Error('缺少有效操作编号或类型');
 const out=Object.create(null);
 for(const [k,v] of Object.entries(a)){
  if(strings.has(k)){if(typeof v!=='string'||v.length>500)throw Error('文本字段格式无效');out[k]=v.trim();}
  else if(numbers.has(k)){if(!['number','string'].includes(typeof v)||!/^\d{1,10}$/.test(String(v))||Number(v)>1000000000)throw Error('数量必须是有效整数');out[k]=v;}
  else throw Error('不支持的字段');
 }
 out.date=new Date().toISOString().slice(0,10);
 return out;
}
function readBody(req,res){return new Promise((resolve,reject)=>{
 let n=0, parts=[],tooBig=false;
 req.on('data',d=>{n+=d.length;if(n>64*1024){if(!tooBig){tooBig=true;send(res,413,{error:'请求过大'});}parts=[];}else parts.push(d);});
 req.on('end',()=>{if(tooBig)return reject(new Error('请求过大'));try{resolve(JSON.parse(Buffer.concat(parts).toString('utf8')))}catch{return reject(new Error('JSON 格式无效'));}});
 req.on('error',reject);
});}
// 打开（并初始化）一个工作区数据库
function openWorkspace(file,identity,isolated,seedEmpty){
 if(file!==':memory:'){
  const dir=path.dirname(file);fs.mkdirSync(dir,{recursive:true,mode:0o700});
  if(isolated&&fs.existsSync(file)){
   const f=fs.lstatSync(file);
   if(!f.isFile()||f.nlink!==1)throw Error('A workspace must use its own regular database file');
  }
 }
 const db=new DatabaseSync(file);
 db.exec('PRAGMA busy_timeout=5000; BEGIN IMMEDIATE;');
 try{
  const schema=db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name IN ('state','workspace_identity')").all().map(x=>x.name);
  if(schema.includes('workspace_identity')){
   const rows=db.prepare('SELECT id FROM workspace_identity').all();
   if(!isolated||rows.length!==1||rows[0].id!==identity)throw Error('Database workspace identity does not match its configuration');
  }else if(isolated){
   if(schema.includes('state'))throw Error('A legacy database cannot be automatically assigned to a workspace');
   db.exec('CREATE TABLE workspace_identity (id TEXT PRIMARY KEY NOT NULL)');
   db.prepare('INSERT INTO workspace_identity VALUES (?)').run(identity);
  }
  db.exec('CREATE TABLE IF NOT EXISTS state (id INTEGER PRIMARY KEY CHECK(id=1), version INTEGER NOT NULL, payload TEXT NOT NULL); CREATE TABLE IF NOT EXISTS audit (id TEXT PRIMARY KEY, role TEXT NOT NULL, kind TEXT NOT NULL, stamp TEXT NOT NULL, version INTEGER NOT NULL, digest TEXT NOT NULL, actor TEXT);');
  if(!db.prepare('PRAGMA table_info(audit)').all().some(col=>col.name==='actor'))db.exec('ALTER TABLE audit ADD COLUMN actor TEXT');
  db.prepare('INSERT OR IGNORE INTO state VALUES (1,0,?)').run(JSON.stringify(seedEmpty?{orders:[],inspections:[],moves:[],receipts:[],actions:[]}:M.sample()));
  db.exec('COMMIT');
 }catch(err){db.exec('ROLLBACK');db.close();throw err;}
 db.exec('PRAGMA journal_mode=WAL');
 return {db,current:db.prepare('SELECT * FROM state WHERE id=1')};
}
function prepareWorkspaces({database,tokens,users,exportToken,exportScopes,workspaces,workspaceDir}){
 const digest=secret=>crypto.createHash('sha256').update(secret).digest();
 const multi=workspaces!==undefined;
 if(multi&&(tokens!==undefined||users!==undefined||database!==undefined||exportToken!==undefined||exportScopes!==undefined))throw Error('Choose either single-workspace or multi-workspace configuration');
 if(!multi&&workspaceDir!==undefined)throw Error('A workspace directory requires multi-workspace configuration');
 if(multi&&(!workspaces||typeof workspaces!=='object'||Array.isArray(workspaces)||typeof workspaceDir!=='string'||!workspaceDir.trim()))throw Error('Configure an object of workspaces and a workspace directory');
 const entries=multi?Object.entries(workspaces):[['default',{tokens,users,exportToken,exportScopes}]];
 if(!entries.length||entries.length>32)throw Error('Configure between one and 32 workspaces');
 const auth=[];
 const specs=entries.map(([id,c])=>{
  if(!/^[a-z][a-z0-9-]{0,39}$/.test(id)||!c||typeof c!=='object'||Array.isArray(c)||Object.keys(c).some(k=>!['tokens','users','exportToken','exportScopes'].includes(k)))throw Error('Invalid workspace configuration');
  const keys=secretMap(c.tokens,c.users,digest);
  if(c.exportToken===undefined&&c.exportScopes!==undefined)throw Error('Export scopes require a separate export token');
  if(c.exportToken!==undefined){
   if(typeof c.exportToken!=='string'||c.exportToken.length<4||c.exportToken.length>512||!/^[!-~]+$/.test(c.exportToken))throw Error('Export token must be at least 4 characters');
   keys.push({role:'export',scopes:Integration.exportScopes(c.exportScopes),hash:digest(c.exportToken)});
  }
  for(const k of keys){
   if(auth.some(previous=>crypto.timingSafeEqual(k.hash,previous.hash)))throw Error('Use a distinct token for each role, export and workspace');
   auth.push({...k,id});
  }
  return {id,database:multi?path.join(path.resolve(workspaceDir),id+'.sqlite'):(database||':memory:'),isolated:multi};
 });
 if(multi)fs.mkdirSync(workspaceDir,{recursive:true,mode:0o700});
 const stores=new Map();
 try{
  for(const spec of specs){stores.set(spec.id,openWorkspace(spec.database,spec.id,spec.isolated));}
 }catch(err){for(const {db} of stores.values())db.close();throw err;}
 return {auth,stores,digest};
}
function createApi({database,tokens,users,html,exportToken,exportScopes,workspaces,workspaceDir}){
 const {auth,stores,digest}=prepareWorkspaces({database,tokens,users,exportToken,exportScopes,workspaces,workspaceDir});
 const dataDir=process.env.ERP_PLATFORM_DIR||path.join(__dirname,'demo-data','platform');
 const secret=process.env.ERP_SESSION_SECRET||'erp-mt-2026-'+crypto.createHash('sha256').update(dataDir).digest('hex').slice(0,16);
 const platform=createPlatform({dataDir,secret});
 const tenantStores=new Map();
 function tenantStore(t){
  if(t.db_file==='LEGACY')return stores.get('default');
  if(tenantStores.has(t.code))return tenantStores.get(t.code);
  const file=platform.workspacePath(t);
  const st=openWorkspace(file,t.code,true,true);
  tenantStores.set(t.code,st);
  return st;
 }
 function stats(t){
  try{
   const st=tenantStore(t);
   const r=st.current.get();
   const state=JSON.parse(r.payload);
   const orders=state.orders||[],receipts=state.receipts||[];
   return {
    version:r.version,
    orders:orders.length,
    done:orders.reduce((a,x)=>a+(Number(x.done)||0),0),
    stock:(state.moves||[]).reduce((a,x)=>a+(Number(x.qty)||0),0),
    receipts:receipts.length,
    locked:!!(state.sys&&state.sys.locked)
   };
  }catch(e){return {error:e.message};}
 }
 const release=require('./package.json').version;
 const index=html?.replace('<meta name="erp-mode" content="offline">','<meta name="erp-mode" content="server">');
 const hashes=(tag)=>[...((index||'').matchAll(new RegExp('<'+tag+'>([\\s\\S]*?)</'+tag+'>','g')))].map(m=>"'sha256-"+crypto.createHash('sha256').update(m[1]).digest('base64')+"'");
 const csp="default-src 'none'; script-src "+hashes('script').join(' ')+"; style-src "+hashes('style').join(' ')+"; connect-src 'self'; form-action 'none'; base-uri 'none'; frame-ancestors 'none'";
 const webDir=path.join(__dirname,'web');
 const pages={'/login.html':'login.html','/register.html':'register.html','/super.html':'super.html','/team.html':'team.html' ,'/password.html':'password.html','/upgrade.html':'upgrade.html'};

 // 识别调用方：静态口令（原有）或平台账号令牌
 function principalOf(req){
  const h=req.headers.authorization;
  if(typeof h!=='string'||!h.startsWith('Bearer '))return null;
  const tok=h.slice(7);
  const hash=digest(tok);
  const k=auth.find(x=>crypto.timingSafeEqual(x.hash,hash));
  if(k)return {kind:'token',key:k};
  const p=platform.verify(tok);
  if(p)return {kind:'user',user:p};
  return null;
 }
 function storeOf(pr){
  if(pr.kind==='token')return {id:pr.key.id,st:stores.get(pr.key.id),role:pr.key.role,actor:pr.key.actor||null,tenantName:'188vip 生产总部'};
  if(pr.user.tenant_id===0)return {id:'platform',st:null,role:'super',actor:pr.user.username,tenantName:'',mods:MODULE_KEYS};
  const t=platform.tenant(pr.user.tenant_id);
  return {id:t.code,st:tenantStore(t),role:pr.user.role,actor:pr.user.username,tenantName:t.name,mods:platform.modsOf(t),trialEnd:t.trial_end||'',plan:t.plan};
 }

 const server=http.createServer(async(req,res)=>{
  let url;try{url=new URL(req.url,'http://127.0.0.1');}catch{return send(res,400,{error:'请求地址无效'});}
  const location=url.pathname;
  const method=req.method;

  // 页面
  // 首页：产品主页（web/landing.html）；应用本体移到 /demo
  if(method==='GET'&&((location==='/'&&!url.searchParams.get('key'))||location==='/index.html')){
   const lp=path.join(webDir,'landing.html');
   if(fs.existsSync(lp)){
    res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'});
    return res.end(fs.readFileSync(lp));
   }
  }
  if(method==='GET'&&(location==='/demo'||location==='/demo/')&&index){
   res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','Content-Security-Policy':csp});
   return res.end(index);
  }
  if(method==='GET'&&pages[location]){
   const file=path.join(webDir,pages[location]);
   if(fs.existsSync(file)){
    res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});
    return res.end(fs.readFileSync(file));
   }
  }
  if(method==='GET'&&location==='/health')return send(res,200,{status:'ok',environment:'demo'});
  if(method==='GET'&&location==='/favicon.ico'){res.writeHead(204);return res.end();}
  if(method==='GET'&&/^\/pay-demo-[a-z0-9-]+\.png$/.test(location)){const f=path.join(webDir,location.slice(1));if(fs.existsSync(f)){res.writeHead(200,{'Content-Type':'image/png','Cache-Control':'public, max-age=600'});return res.end(fs.readFileSync(f));}}

  // 无需登录的账号接口
  if(method==='POST'&&location==='/api/auth/login'){
   let b;try{b=await readBody(req,res);}catch{return send(res,400,{error:'JSON 格式无效'});}
   const r=platform.login(b.username,b.password);
   if(!r||r.error)return send(res,401,{error:(r&&r.error)||'账号或密码错误'});
   return send(res,200,{token:r.token,user:r.user});
  }
  if(method==='POST'&&location==='/api/auth/register'){
   let b;try{b=await readBody(req,res);}catch{return send(res,400,{error:'JSON 格式无效'});}
   const company=String(b.company||'').trim(), username=String(b.username||'').trim(), pwd=String(b.password||''), name=String(b.real_name||'').trim()||'管理员';
   if(!company)return send(res,400,{error:'请填写企业名称'});
   if(!/^[A-Za-z0-9_]{3,32}$/.test(username))return send(res,400,{error:'账号需 3-32 位字母、数字或下划线'});
   if(pwd.length<6)return send(res,400,{error:'密码至少 6 位'});
   if(username.toLowerCase()==='super'||platform.usernameTaken(username))return send(res,409,{error:'该账号已被占用'});
   const {tenant,userId}=platform.createTenant({company,username,password:pwd,real_name:name,phone:b.phone,trialDays:TRIAL_DAYS});
   const u=platform.user(userId);
   try{tenantStore(tenant);}catch(e){/* 首次访问时再建库 */}
   return send(res,200,{token:platform.issue(u),user:{id:u.id,username:u.username,real_name:u.real_name,role:'admin',tenant_id:u.tenant_id,tenant:tenant.name,modules:platform.modsOf(tenant)},tenant:{id:tenant.id,code:tenant.code,name:tenant.name,trial_end:tenant.trial_end||'',modules:platform.modsOf(tenant)}});
  }

  const pr=principalOf(req);
  if(!pr)return send(res,401,{error:'未经授权'});
  const me=storeOf(pr);

  // 当前账号
  if(method==='GET'&&location==='/api/auth/me'){
   return send(res,200,{id:pr.kind==='user'?pr.user.uid:0,username:me.actor||('token:'+me.role),role:me.role,tenant_id:pr.kind==='user'?pr.user.tenant_id:1,tenant_name:me.tenantName,modules:me.mods||MODULE_KEYS,trial_end:me.trialEnd||'',plan:me.plan||'paid'});
  }

  // 修改自己的登录密码
  if(method==='POST'&&location==='/api/auth/password'){
   if(pr.kind!=='user')return send(res,400,{error:'当前入口不支持修改密码'});
   let b;try{b=await readBody(req,res);}catch{return send(res,400,{error:'JSON 格式无效'});}
   const oldPwd=String(b.old_password||''),newPwd=String(b.new_password||'');
   if(newPwd.length<6)return send(res,400,{error:'新密码至少 6 位'});
   if(!platform.checkPassword(pr.user.username,oldPwd))return send(res,400,{error:'原密码不正确'});
   platform.setPassword(pr.user.username,newPwd);
   return send(res,200,{ok:true});
  }

  // 企业管理员：员工账号管理
  if(location.startsWith('/api/users')){
   if(me.role!=='admin')return send(res,403,{error:'仅企业管理员可管理员工'});
   const tid=pr.kind==='user'&&pr.user.tenant_id>0?pr.user.tenant_id:1;
   if(method==='GET'&&location==='/api/users'){
    return send(res,200,{users:platform.listTenantUsers(tid).map(u=>({...u,role_name:ROLE_NAMES[u.role]||u.role}))});
   }
   if(method==='POST'&&location==='/api/users'){
    let b;try{b=await readBody(req,res);}catch{return send(res,400,{error:'JSON 格式无效'});}
    const username=String(b.username||'').trim(), pwd=String(b.password||''), role=String(b.role||'');
    if(!/^[A-Za-z0-9_]{3,32}$/.test(username))return send(res,400,{error:'账号需 3-32 位字母、数字或下划线'});
    if(pwd.length<6)return send(res,400,{error:'密码至少 6 位'});
    if(role==='super'||!ROLES.includes(role))return send(res,400,{error:'岗位不合法'});
    if(platform.usernameTaken(username))return send(res,409,{error:'该账号已被占用'});
    const id=platform.createUser(tid,{username,password:pwd,real_name:b.real_name,role,phone:b.phone,department:b.department});
    return send(res,200,{id});
   }
   if(method==='PUT'&&/^\/api\/users\/\d+$/.test(location)){
    const id=Number(location.split('/').pop());
    const u=platform.user(id);
    if(!u||u.tenant_id!==tid)return send(res,404,{error:'员工不存在'});
    let b;try{b=await readBody(req,res);}catch{return send(res,400,{error:'JSON 格式无效'});}
    const sets=[];const vals=[];
    if(b.real_name!==undefined){sets.push('real_name=?');vals.push(String(b.real_name));}
    if(b.phone!==undefined){sets.push('phone=?');vals.push(String(b.phone));}
    if(b.department!==undefined){sets.push('department=?');vals.push(String(b.department));}
    if(b.status!==undefined){sets.push('status=?');vals.push(Number(b.status)?1:0);}
    if(b.role!==undefined){if(!ROLES.includes(b.role))return send(res,400,{error:'岗位不合法'});sets.push('role=?');vals.push(b.role);}
    if(b.password){if(String(b.password).length<6)return send(res,400,{error:'密码至少 6 位'});sets.push('password=?');vals.push(platform.hash(b.password));}
    if(!sets.length)return send(res,400,{error:'没有需要更新的字段'});
    platform.db.prepare(`UPDATE users SET ${sets.join(',')} WHERE id=?`).run(...vals,id);
    return send(res,200,{id});
   }
   if(method==='DELETE'&&/^\/api\/users\/\d+$/.test(location)){
    const id=Number(location.split('/').pop());
    const u=platform.user(id);
    if(!u||u.tenant_id!==tid)return send(res,404,{error:'员工不存在'});
    if(pr.kind==='user'&&pr.user.uid===id)return send(res,400,{error:'不能删除当前登录账号'});
    platform.db.prepare('DELETE FROM users WHERE id=?').run(id);
    return send(res,200,{ok:true});
   }
   return send(res,404,{error:'无此入口'});
  }

  // 企业侧：自助升级正式版（套餐 / 缴费渠道 / 缴费码订单）
  if(location.startsWith('/api/upgrade')){
   if(pr.kind!=='user'||!pr.user.tenant_id)return send(res,403,{error:'仅企业自建账号可自助升级'});
   if(pr.user.role!=='admin'&&pr.user.role!=='finance')return send(res,403,{error:'仅企业管理员或财务可操作升级'});
   const ut=platform.tenant(pr.user.tenant_id);
   if(!ut)return send(res,404,{error:'企业不存在'});
   if(method==='GET'&&location==='/api/upgrade/info'){
    return send(res,200,{
     tenant:{id:ut.id,name:ut.name,plan:ut.plan,trial_end:ut.trial_end||''},
     plans:platform.plans().filter(p=>p.status===1),
     channels:platform.channels(true).map(c=>({id:c.id,name:c.name,kind:c.kind,account:c.account,qr:c.qr,note:c.note})),
     orders:platform.upgradeOrders(ut.id)
    });
   }
   if(method==='POST'&&location==='/api/upgrade/orders'){
    let b;try{b=await readBody(req,res);}catch{return send(res,400,{error:'JSON 格式无效'});}
    const p=platform.plans().filter(x=>x.id===Number(b.plan_id)&&x.status===1)[0];
    if(!p)return send(res,400,{error:'该套餐不可用'});
    const c=platform.channels(true).filter(x=>x.id===Number(b.channel_id))[0];
    if(!c)return send(res,400,{error:'该缴费渠道不可用'});
    const o=platform.createUpgradeOrder({tenant:ut,plan:p,channel:c,contact:String(b.contact||'').slice(0,64),note:String(b.note||'').slice(0,200)});
    return send(res,200,{order:o,channel:{id:c.id,name:c.name,kind:c.kind,account:c.account,qr:c.qr,note:c.note},plan:{id:p.id,name:p.name,months:p.months,price:p.price}});
   }
   if(method==='POST'&&/^\/api\/upgrade\/orders\/\d+\/declare$/.test(location)){
    const id=Number(location.split('/')[4]);
    const o=platform.upgradeOrder(id);
    if(!o||o.tenant_id!==ut.id)return send(res,404,{error:'订单不存在'});
    let b={};try{b=await readBody(req,res);}catch{}
    return send(res,200,{order:platform.declareOrder(id,{holder:String(b.holder||'').slice(0,64),note:b.note===undefined?undefined:String(b.note).slice(0,200)})});
   }
   return send(res,404,{error:'无此入口'});
  }

  // 平台总后台
  if(location.startsWith('/api/platform')){
   if(me.role!=='super')return send(res,403,{error:'仅平台超管可用'});
   if(method==='GET'&&location==='/api/platform/overview'){
    const rows=platform.tenants().map(t=>({...t,modules:platform.modsOf(t),trial_ended:platform.trialEnded(t),users:platform.listTenantUsers(t.id).length,...stats(t)}));
    const sum=rows.reduce((a,r)=>({tenants:a.tenants+1,active:a.active+(r.status===1?1:0),users:a.users+(r.users||0),orders:a.orders+(r.orders||0),done:a.done+(r.done||0),stock:a.stock+(r.stock||0)}),{tenants:0,active:0,users:0,orders:0,done:0,stock:0});
    return send(res,200,{sum,tenants:rows,modules:MODULES,trial_days:TRIAL_DAYS});
   }
   if(method==='GET'&&location==='/api/platform/orders'){
    const out=[];
    for(const t of platform.tenants()){
     try{
      const st=tenantStore(t);const state=JSON.parse(st.current.get().payload);
      (state.orders||[]).forEach(o=>out.push({tenant_id:t.id,tenant:t.name,no:o.no,sku:o.sku,status:o.stage,planned:o.planned,done:o.done,good:o.good,bad:o.bad,factory:o.factory,due:o.due}));
     }catch(e){/* 跳过异常企业 */}
    }
    return send(res,200,{orders:out.slice(0,500)});
   }
   if(method==='POST'&&/^\/api\/platform\/users\/\d+\/status$/.test(location)){
    const id=Number(location.split('/')[4]);
    let b;try{b=await readBody(req,res);}catch{return send(res,400,{error:'JSON 格式无效'});}
    const u=platform.setUserStatus(id,Number(b.status));
    if(!u)return send(res,404,{error:'账号不存在'});
    return send(res,200,{id:u.id,status:u.status});
   }
   if(method==='GET'&&location==='/api/platform/users'){
    const out=[];
    for(const t of platform.tenants()){
     platform.listTenantUsers(t.id).forEach(u=>out.push({tenant:t.name,...u}));
    }
    return send(res,200,{users:out});
   }
   if(method==='POST'&&location==='/api/platform/tenants'){
    let b;try{b=await readBody(req,res);}catch{return send(res,400,{error:'JSON 格式无效'});}
    const company=String(b.company||'').trim(),username=String(b.username||'').trim(),pwd=String(b.password||'');
    if(!company)return send(res,400,{error:'请填写企业名称'});
    if(!/^[A-Za-z0-9_]{3,32}$/.test(username))return send(res,400,{error:'账号需 3-32 位字母、数字或下划线'});
    if(pwd.length<6)return send(res,400,{error:'密码至少 6 位'});
    if(platform.usernameTaken(username))return send(res,409,{error:'该账号已被占用'});
    const daysGiven=b.trialDays!==undefined&&b.trialDays!==null&&String(b.trialDays).trim()!=='';
    const {tenant}=platform.createTenant({company,username,password:pwd,real_name:b.real_name,phone:b.phone,modules:Array.isArray(b.modules)?b.modules:undefined,trialDays:daysGiven?b.trialDays:undefined,plan:b.plan,remark:'平台开通'});
    return send(res,200,{tenant,modules:platform.modsOf(tenant)});
   }
   if(method==='POST'&&/^\/api\/platform\/tenants\/\d+\/reset-password$/.test(location)){
    const id=Number(location.split('/')[4]);
    const t=platform.tenant(id);if(!t)return send(res,404,{error:'企业不存在'});
    let b;try{b=await readBody(req,res);}catch{return send(res,400,{error:'JSON 格式无效'});}
    const username=String(b.username||'').trim(),pwd=String(b.password||'');
    if(!username||pwd.length<6)return send(res,400,{error:'请填写账号和至少 6 位新密码'});
    const u=platform.db.prepare('SELECT id FROM users WHERE username=? AND tenant_id=?').get(username,id);
    if(!u)return send(res,404,{error:'该企业没有这个账号'});
    platform.db.prepare('UPDATE users SET password=? WHERE id=?').run(platform.hash(pwd),u.id);
    return send(res,200,{ok:true});
   }
   if(method==='POST'&&/^\/api\/platform\/tenants\/\d+\/modules$/.test(location)){
    const id=Number(location.split('/')[4]);
    if(!platform.tenant(id))return send(res,404,{error:'企业不存在'});
    let b;try{b=await readBody(req,res);}catch{return send(res,400,{error:'JSON 格式无效'});}
    const list=Array.isArray(b.modules)?b.modules:(typeof b.modules==='string'?b.modules.split(','):[]);
    const t=platform.setModules(id,list.join(','));
    return send(res,200,{id,modules:platform.modsOf(t)});
   }
   if(method==='POST'&&/^\/api\/platform\/tenants\/\d+\/end-trial$/.test(location)){
    const id=Number(location.split('/')[4]);
    if(!platform.tenant(id))return send(res,404,{error:'企业不存在'});
    const t=platform.endTrial(id);
    return send(res,200,{id,status:t.status,trial_end:t.trial_end});
   }
   if(method==='POST'&&/^\/api\/platform\/tenants\/\d+\/trial$/.test(location)){
    const id=Number(location.split('/')[4]);
    if(!platform.tenant(id))return send(res,404,{error:'企业不存在'});
    let b;try{b=await readBody(req,res);}catch{return send(res,400,{error:'JSON 格式无效'});}
    if(b&&b.plan==='paid'){const pt=platform.setPaid(id);return send(res,200,{id,plan:'paid',trial_end:pt.trial_end||''});}
    const t=platform.setTrial(id,Number(b.days)||0);
    return send(res,200,{id,trial_end:t.trial_end});
   }
   if(method==='DELETE'&&/^\/api\/platform\/tenants\/\d+$/.test(location)){
    const id=Number(location.split('/').pop());
    const t=platform.tenant(id);if(!t)return send(res,404,{error:'企业不存在'});
    const r=platform.deleteTenant(id);
    if(r===false)return send(res,400,{error:'总部企业不可删除'});
    return send(res,200,{id});
   }
   if(method==='DELETE'&&/^\/api\/platform\/users\/\d+$/.test(location)){
    const id=Number(location.split('/').pop());
    const r=platform.deleteUser(id);
    if(r===null)return send(res,404,{error:'账号不存在'});
    if(r===false)return send(res,400,{error:'平台超管账号不可删除'});
    return send(res,200,{id,username:r.username});
   }
   if(method==='PUT'&&/^\/api\/platform\/tenants\/\d+$/.test(location)){
    const id=Number(location.split('/').pop());
    const t=platform.tenant(id);if(!t)return send(res,404,{error:'企业不存在'});
    let b;try{b=await readBody(req,res);}catch{return send(res,400,{error:'JSON 格式无效'});}
    const sets=[];const vals=[];
    for(const f of ['name','status','plan','contact','phone','remark','trial_end']){if(b[f]!==undefined){sets.push(f+'=?');vals.push(b[f]);}}
    if(!sets.length)return send(res,400,{error:'没有需要更新的字段'});
    platform.db.prepare(`UPDATE tenants SET ${sets.join(',')} WHERE id=?`).run(...vals,id);
    return send(res,200,{id});
   }
   // 收费设置：套餐 / 缴费渠道 / 升级订单
   if(method==='GET'&&location==='/api/platform/pay'){
    return send(res,200,{plans:platform.plans(),channels:platform.channels(false),orders:platform.upgradeOrders(0),kinds:platform.CHANNEL_KINDS});
   }
   if(method==='POST'&&location==='/api/platform/channels'){
    let b;try{b=await readBody(req,res);}catch{return send(res,400,{error:'JSON 格式无效'});}
    if(!String(b.name||'').trim())return send(res,400,{error:'渠道名称必填'});
    return send(res,200,{channel:platform.addChannel(b)});
   }
   if(method==='PUT'&&/^\/api\/platform\/channels\/\d+$/.test(location)){
    const id=Number(location.split('/')[4]);
    let b;try{b=await readBody(req,res);}catch{return send(res,400,{error:'JSON 格式无效'});}
    const c=platform.saveChannel(id,b);
    if(!c)return send(res,404,{error:'渠道不存在'});
    return send(res,200,{channel:c});
   }
   if(method==='DELETE'&&/^\/api\/platform\/channels\/\d+$/.test(location)){
    const id=Number(location.split('/')[4]);
    const c=platform.delChannel(id);
    if(!c)return send(res,404,{error:'渠道不存在'});
    return send(res,200,{id});
   }
   if(method==='PUT'&&/^\/api\/platform\/plans\/\d+$/.test(location)){
    const id=Number(location.split('/')[4]);
    let b;try{b=await readBody(req,res);}catch{return send(res,400,{error:'JSON 格式无效'});}
    const p=platform.savePlan(id,b);
    if(!p)return send(res,404,{error:'套餐不存在'});
    return send(res,200,{plan:p});
   }
   if(method==='POST'&&/^\/api\/platform\/upgrade-orders\/\d+\/(confirm|reject)$/.test(location)){
    const parts=location.split('/'),id=Number(parts[4]),act=parts[5];
    let b={};try{b=await readBody(req,res);}catch{}
    if(act==='confirm'){
     const r=platform.confirmOrder(id,me.actor||'平台超管');
     if(!r)return send(res,400,{error:'订单不存在或已处理'});
     return send(res,200,{order:r.order,tenant:{id:r.tenant.id,name:r.tenant.name,plan:r.tenant.plan,trial_end:r.tenant.trial_end}});
    }
    const o=platform.rejectOrder(id,me.actor||'平台超管',String(b.reason||''));
    if(!o)return send(res,400,{error:'订单不存在或已处理'});
    return send(res,200,{order:o});
   }
   return send(res,404,{error:'无此入口'});
  }

  if(pr.kind==='user'&&pr.user.tenant_id===0)return send(res,403,{error:'平台超管请使用总后台'});
  const {db,current}=me.st;
  const key={role:me.role,actor:me.actor};
  const scope=Integration.paths.get(location);
  if(scope){
   if(me.role!=='export')return send(res,401,{error:'需要独立的接口口令'});
   if(!key.scopes||!key.scopes.has(scope))return send(res,403,{error:'此接口口令未获准读取该类数据'});
   if(req.method!=='GET'){res.setHeader('Allow','GET');return send(res,405,{error:'只读接口'});}
   const r=current.get();
   if(scope==='receipts'){const [status,result]=Integration.receiptPage({url,record:r,workspace:me.id});return send(res,status,result);}
   const state=JSON.parse(r.payload);
   return send(res,200,{environment:'demo',release,productionOrders:state.orders.length});
  }
  if(req.method==='GET'&&location==='/session')return send(res,200,{role:me.role,workspace:me.id,...(key.actor?{actor:key.actor}:{}),tenant:me.tenantName,modules:me.mods||MODULE_KEYS,trial_end:me.trialEnd||'',plan:me.plan||'paid'});
  if(req.method==='GET'&&location==='/state'){const r=current.get();return send(res,200,{version:r.version,state:JSON.parse(r.payload)});}
  if(req.method==='GET'&&location==='/audit'){
   if(me.role!=='admin')return send(res,403,{error:'只有管理员可查审核日志'});
   return send(res,200,{entries:db.prepare('SELECT id,actor,role,kind,stamp,version FROM audit ORDER BY version DESC LIMIT 200').all()});
  }
  if(req.method!=='POST'||location!=='/actions')return send(res,404,{error:'无此入口'});
  if(!/^application\/json(?:;|$)/i.test(req.headers['content-type']||''))return send(res,415,{error:'需要 JSON'});
  let body,a;try{body=await readBody(req,res);a=validate(body.action);}catch(err){if(!res.writableEnded)send(res,400,{error:err.message});return;}
  const d=crypto.createHash('sha256').update(JSON.stringify(Object.fromEntries(Object.entries(a).filter(([k])=>k!=='date').sort()))).digest('hex');
  const kind=a.kind==='flow'||a.kind==='master'?a.type:a.kind;
  const MODULE_OF_KIND={rd:/^rd/,ie:/^ie/,fin:/^fin/,reconcile:'fin',piece:'fin'};
  const needMod=kind.startsWith('rd')||kind.startsWith('ie')?'rd':(kind.startsWith('fin')||kind==='reconcile'||kind==='piece')?'fin':null;
  if(needMod&&Array.isArray(me.mods)&&!me.mods.includes(needMod))return send(res,403,{error:'当前企业未开通该模块，请联系管理员'});
  if(me.role!=='admin'&&!(allowed.get(me.role)&&allowed.get(me.role).has(kind)))return send(res,403,{error:'该角色无权执行此动作'});
  if(!core.has(a.kind)&&!['flow','master'].includes(a.kind)&&!L.kinds.has(a.kind)&&!F.kinds.has(a.kind)&&!D.kinds.has(a.kind)&&!G.kinds.has(a.kind)&&!H.kinds.has(a.kind)&&!A.kinds.has(a.kind)&&!P.kinds.has(a.kind))return send(res,400,{error:'不支持的操作'});
  db.exec('BEGIN IMMEDIATE');let finished=false;
  try{
   const r=current.get();
   const used=db.prepare('SELECT actor,role,digest,version FROM audit WHERE id=?').get(a.id);
   if(used){
    if(used.digest!==d||used.role!==me.role||used.actor!==key.actor)return send(res,409,{error:'操作编号已被用于另一操作'});
    return send(res,200,{version:r.version,appliedVersion:used.version,duplicate:true});
   }
   if(!Number.isSafeInteger(body.version)||body.version!==r.version)return send(res,409,{error:'数据已改变，请先刷新',version:r.version});
   const old=JSON.parse(r.payload);
   if(A.locked(old)&&a.kind!=='sysControl')return send(res,423,{error:'工作区已冻结写入'});
   let next;try{next=P.kinds.has(a.kind)?P.apply(old,a):A.kinds.has(a.kind)?A.apply(old,a):['flow','master'].includes(a.kind)?E.update(old,a):L.kinds.has(a.kind)?L.update(old,a):F.kinds.has(a.kind)?F.update(old,a):D.kinds.has(a.kind)?D.change(old,a):G.kinds.has(a.kind)?G.apply(old,a):H.kinds.has(a.kind)?H.apply(old,a):M.apply(old,a);}catch(err){return send(res,422,{error:err.message});}
   db.prepare('UPDATE state SET version=?,payload=? WHERE id=1').run(r.version+1,JSON.stringify(next));
   db.prepare('INSERT INTO audit (id,role,kind,stamp,version,digest,actor) VALUES (?,?,?,?,?,?,?)').run(a.id,me.role,kind,new Date().toISOString(),r.version+1,d,key.actor);
   db.exec('COMMIT');finished=true;return send(res,200,{version:r.version+1});
  }catch{return send(res,500,{error:'保存失败，未提交事务'});}
  finally{if(!finished)db.exec('ROLLBACK');}
 });
 server.on('close',()=>{for(const {db} of stores.values())db.close();for(const {db} of tenantStores.values())db.close();});
 return server;
}
if(require.main===module){
 try{
 process.umask(0o077);
 const multi=process.env.ERP_WORKSPACES_JSON!==undefined;
 const ui=path.join(__dirname,'生产ERP-独立演示-v15.html');
 const html=fs.existsSync(ui)?fs.readFileSync(ui,'utf8'):undefined;
 let opts;
 if(multi){
  if(['ERP_DB','ERP_TOKENS_JSON','ERP_USERS_JSON','ERP_EXPORT_TOKEN','ERP_EXPORT_SCOPES_JSON'].some(k=>process.env[k]!==undefined))throw Error('Do not mix single- and multi-workspace environment variables');
  opts={workspaces:JSON.parse(process.env.ERP_WORKSPACES_JSON),workspaceDir:process.env.ERP_WORKSPACE_DIR};
 }else{
  if(process.env.ERP_WORKSPACE_DIR!==undefined)throw Error('ERP_WORKSPACE_DIR requires ERP_WORKSPACES_JSON');
  const database=process.env.ERP_DB||path.join(__dirname,'demo-data','erp.sqlite');
  fs.mkdirSync(path.dirname(database),{recursive:true,mode:0o700});
  opts={database,tokens:process.env.ERP_TOKENS_JSON===undefined?undefined:JSON.parse(process.env.ERP_TOKENS_JSON),users:process.env.ERP_USERS_JSON===undefined?undefined:JSON.parse(process.env.ERP_USERS_JSON),exportToken:process.env.ERP_EXPORT_TOKEN,exportScopes:process.env.ERP_EXPORT_SCOPES_JSON===undefined?undefined:JSON.parse(process.env.ERP_EXPORT_SCOPES_JSON)};
 }
 const server=createApi({...opts,html});
 server.listen(Number(process.env.PORT||8787),'127.0.0.1',()=>console.log('独立验收 API: http://127.0.0.1:'+server.address().port));
 }catch(err){console.error(err.message);process.exitCode=1;}
}
module.exports={createApi};
