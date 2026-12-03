'use strict';
const http=require('node:http');
const fs=require('node:fs');
const path=require('node:path');
const crypto=require('node:crypto');
const Integration=require('./integrations.cjs');
const {DatabaseSync}=require('node:sqlite');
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
  if(typeof secret!=='string'||secret.length<24||secret.length>512||!/^[!-~]+$/.test(secret))throw Error('Credential must contain 24 to 512 printable non-space characters');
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
 req.on('data',d=>{n+=d.length;if(n>16*1024){if(!tooBig){tooBig=true;send(res,413,{error:'请求过大'});}parts=[];}else parts.push(d);});
 req.on('end',()=>{if(tooBig)return reject(new Error('请求过大'));try{resolve(JSON.parse(Buffer.concat(parts).toString('utf8')))}catch{return reject(new Error('JSON 格式无效'));}});
 req.on('error',reject);
});}
// Resolve a workspace exclusively from the server-side credential registry.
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
   if(typeof c.exportToken!=='string'||c.exportToken.length<24||c.exportToken.length>512||!/^[!-~]+$/.test(c.exportToken))throw Error('Export token must be at least 24 characters');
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
 try {
  for(const spec of specs){
   if(spec.isolated&&fs.existsSync(spec.database)){
    const f=fs.lstatSync(spec.database);
    if(!f.isFile()||f.nlink!==1)throw Error('A workspace must use its own regular database file');
   }
   const db=new DatabaseSync(spec.database);
   stores.set(spec.id,{db});
   db.exec('PRAGMA busy_timeout=5000; BEGIN IMMEDIATE;');
   try{
    const schema=db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name IN ('state','workspace_identity')").all().map(x=>x.name);
    if(schema.includes('workspace_identity')){
     const identity=db.prepare('SELECT id FROM workspace_identity').all();
     if(!spec.isolated||identity.length!==1||identity[0].id!==spec.id)throw Error('Database workspace identity does not match its configuration');
    }else if(spec.isolated){
     if(schema.includes('state'))throw Error('A legacy database cannot be automatically assigned to a workspace');
     db.exec('CREATE TABLE workspace_identity (id TEXT PRIMARY KEY NOT NULL)');
     db.prepare('INSERT INTO workspace_identity VALUES (?)').run(spec.id);
    }
    db.exec('CREATE TABLE IF NOT EXISTS state (id INTEGER PRIMARY KEY CHECK(id=1), version INTEGER NOT NULL, payload TEXT NOT NULL); CREATE TABLE IF NOT EXISTS audit (id TEXT PRIMARY KEY, role TEXT NOT NULL, kind TEXT NOT NULL, stamp TEXT NOT NULL, version INTEGER NOT NULL, digest TEXT NOT NULL, actor TEXT);');
    if(!db.prepare('PRAGMA table_info(audit)').all().some(col=>col.name==='actor'))db.exec('ALTER TABLE audit ADD COLUMN actor TEXT');
    db.prepare('INSERT OR IGNORE INTO state VALUES (1,0,?)').run(JSON.stringify(M.sample()));
    db.exec('COMMIT');
   }catch(err){db.exec('ROLLBACK');throw err;}
   db.exec('PRAGMA journal_mode=WAL');
   stores.get(spec.id).current=db.prepare('SELECT * FROM state WHERE id=1');
  }
 }catch(err){for(const {db} of stores.values())db.close();throw err;}
 return {auth,stores,digest};
}
function createApi({database,tokens,users,html,exportToken,exportScopes,workspaces,workspaceDir}){
 const {auth,stores,digest}=prepareWorkspaces({database,tokens,users,exportToken,exportScopes,workspaces,workspaceDir});
 const release=require('./package.json').version;
 const index=html?.replace('<meta name="erp-mode" content="offline">','<meta name="erp-mode" content="server">');
 const hashes=(tag)=>[...((index||'').matchAll(new RegExp('<'+tag+'>([\\s\\S]*?)</'+tag+'>','g')))].map(m=>"'sha256-"+crypto.createHash('sha256').update(m[1]).digest('base64')+"'");
 const csp="default-src 'none'; script-src "+hashes('script').join(' ')+"; style-src "+hashes('style').join(' ')+"; connect-src 'self'; form-action 'none'; base-uri 'none'; frame-ancestors 'none'";

 const server=http.createServer(async(req,res)=>{
  let url;try{url=new URL(req.url,'http://127.0.0.1');}catch{return send(res,400,{error:'请求地址无效'});}
  const location=url.pathname;
  if(req.method==='GET'&&location==='/'&&index){
   res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','Content-Security-Policy':csp});
   return res.end(index);
  }
  if(req.method==='GET'&&location==='/health')return send(res,200,{status:'ok',environment:'demo'});
  const h=req.headers.authorization;
  if(typeof h!=='string'||!h.startsWith('Bearer '))return send(res,401,{error:'未经授权'});
  const hash=digest(h.slice(7));
  const key=auth.find(k=>crypto.timingSafeEqual(k.hash,hash));
  if(!key) return send(res,401,{error:'未经授权'});
  const {db,current}=stores.get(key.id);
  const scope=Integration.paths.get(location);
  if(scope){
   if(key.role!=='export')return send(res,401,{error:'需要独立的接口口令'});
   if(!key.scopes.has(scope))return send(res,403,{error:'此接口口令未获准读取该类数据'});
   if(req.method!=='GET'){res.setHeader('Allow','GET');return send(res,405,{error:'只读接口'});}
   const r=current.get();
   if(scope==='receipts'){const [status,result]=Integration.receiptPage({url,record:r,workspace:key.id});return send(res,status,result);}
   const state=JSON.parse(r.payload);
   return send(res,200,{environment:'demo',release,productionOrders:state.orders.length});
  }
  if(key.role==='export')return send(res,401,{error:'未经授权'});
  if(req.method==='GET'&&location==='/session')return send(res,200,{role:key.role,workspace:key.id,...(key.actor?{actor:key.actor}:{})});
  if(req.method==='GET'&&location==='/state'){const r=current.get();return send(res,200,{version:r.version,state:JSON.parse(r.payload)});}
  if(req.method==='GET'&&location==='/audit'){
   if(key.role!=='admin')return send(res,403,{error:'只有管理员可查审核日志'});
   return send(res,200,{entries:db.prepare('SELECT id,actor,role,kind,stamp,version FROM audit ORDER BY version DESC LIMIT 200').all()});
  }
  if(req.method!=='POST'||location!=='/actions')return send(res,404,{error:'无此入口'});
  if(!/^application\/json(?:;|$)/i.test(req.headers['content-type']||''))return send(res,415,{error:'需要 JSON'});
  let body,a;try{body=await readBody(req,res);a=validate(body.action);}catch(err){if(!res.writableEnded)send(res,400,{error:err.message});return;}
  const d=crypto.createHash('sha256').update(JSON.stringify(Object.fromEntries(Object.entries(a).filter(([k])=>k!=='date').sort()))).digest('hex');
  const kind=a.kind==='flow'||a.kind==='master'?a.type:a.kind;
  if(key.role!=='admin'&&!allowed.get(key.role).has(kind))return send(res,403,{error:'该角色无权执行此动作'});
  if(!core.has(a.kind)&&!['flow','master'].includes(a.kind)&&!L.kinds.has(a.kind)&&!F.kinds.has(a.kind)&&!D.kinds.has(a.kind)&&!G.kinds.has(a.kind)&&!H.kinds.has(a.kind)&&!A.kinds.has(a.kind)&&!P.kinds.has(a.kind))return send(res,400,{error:'不支持的操作'});
  db.exec('BEGIN IMMEDIATE');let finished=false;
  try{
   const r=current.get();
   const used=db.prepare('SELECT actor,role,digest,version FROM audit WHERE id=?').get(a.id);
   if(used){
    if(used.digest!==d||used.role!==key.role||used.actor!==key.actor)return send(res,409,{error:'操作编号已被用于另一操作'});
    return send(res,200,{version:r.version,appliedVersion:used.version,duplicate:true});
   }
   if(!Number.isSafeInteger(body.version)||body.version!==r.version)return send(res,409,{error:'数据已改变，请先刷新',version:r.version});
   const old=JSON.parse(r.payload);
   if(A.locked(old)&&a.kind!=='sysControl')return send(res,423,{error:'工作区已冻结写入'});
   let next;try{next=P.kinds.has(a.kind)?P.apply(old,a):A.kinds.has(a.kind)?A.apply(old,a):['flow','master'].includes(a.kind)?E.update(old,a):L.kinds.has(a.kind)?L.update(old,a):F.kinds.has(a.kind)?F.update(old,a):D.kinds.has(a.kind)?D.change(old,a):G.kinds.has(a.kind)?G.apply(old,a):H.kinds.has(a.kind)?H.apply(old,a):M.apply(old,a);}catch(err){return send(res,422,{error:err.message});}
   db.prepare('UPDATE state SET version=?,payload=? WHERE id=1').run(r.version+1,JSON.stringify(next));
   db.prepare('INSERT INTO audit (id,role,kind,stamp,version,digest,actor) VALUES (?,?,?,?,?,?,?)').run(a.id,key.role,kind,new Date().toISOString(),r.version+1,d,key.actor);
   db.exec('COMMIT');finished=true;return send(res,200,{version:r.version+1});
  }catch{return send(res,500,{error:'保存失败，未提交事务'});}
  finally{if(!finished)db.exec('ROLLBACK');}
 });
 server.on('close',()=>{for(const {db} of stores.values())db.close();});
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
