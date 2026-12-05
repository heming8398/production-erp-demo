// 把 index.in.html 里的 /*CATALOG*/ 等占位符替换成各 js 源码，生成单文件演示 HTML。
// 产物「生产ERP-独立演示-v15.html」已纳入 CI（.github/workflows/rebuild-demo-html.yml）自动回写。
const fs=require('node:fs');
let s=fs.readFileSync('index.in.html','utf8');
const input={CATALOG:'catalog.js',MODEL:'model.js',EXTRA:'extended.js',EXTUI:'extended-ui.js',TRANSPORT:'browser-transport.js',LINKS:'production-links.js',LINKUI:'links-ui.js',FLOOR:'shopfloor.js',FLOORUI:'floor-ui.js',RESEARCH:'research.js',RESEARCHUI:'research-ui.js',LEDGER:'ledger.js',LEDGERUI:'ledger-ui.js',LOGISTICS:'logistics.js',LOGISTICSUI:'logistics-ui.js',ADMIN:'admin.js',ADMINUI:'admin-ui.js',PRINTMODEL:'print-demo.js',PRINTUI:'print-demo-ui.js'};
for(const [marker,fn] of Object.entries(input)){
 const key='/*'+marker+'*/';
 if(!s.includes(key))throw Error('Missing '+marker);
 s=s.replace(key,()=>fs.readFileSync(fn,'utf8'));
}
s=s.replace('/*RELEASE*/',()=> 'globalThis.erpRelease='+JSON.stringify({version:require('./package.json').version})+';');
for(const m of s.matchAll(/<script>([\s\S]*?)<\/script>/g))new(require('node:vm').Script)(m[1]);
fs.writeFileSync('生产ERP-独立演示-v15.html',s);
