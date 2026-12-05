/**
 * 平台层：企业租户注册表、账号体系、会话令牌（多租户 ERP）
 * - tenants：每家企业在 tenants 目录下拥有独立的 sqlite 工作区文件（天然数据隔离）
 * - users：平台超管（tenant_id=0, role=super）+ 各企业管理员/员工
 * - 会话：HMAC 签名令牌，无需服务端会话表
 */
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { DatabaseSync } = require('node:sqlite');

const ROLES = ['admin', 'planner', 'warehouse', 'buyer', 'quality', 'operator', 'finance', 'reader',
  'designer', 'reviewer', 'samplekeeper', 'printoperator', 'financeReviewer', 'cashier'];
const ROLE_NAMES = {
  super: '平台超管', admin: '企业管理员', planner: '生产计划', warehouse: '仓库',
  buyer: '采购', quality: '质检', operator: '车间报工', finance: '财务', reader: '只读',
  designer: '研发设计', reviewer: '研发审批', samplekeeper: '样衣管理', printoperator: '打印操作',
  financeReviewer: '财务审批', cashier: '出纳'
};
const MODULES = [
  ['core', '工作台与基础设置'], ['goods', '商品与款号'], ['material', '物料与采购'],
  ['prod', '生产跟进与车间'], ['rd', '研发打样'], ['fin', '财务对账'], ['report', '报表分析']
];
const MODULE_KEYS = MODULES.map(m => m[0]);
const ALL_MODULES = MODULE_KEYS.join(',');
const TRIAL_DAYS = 14;
const DEFAULT_SUPER_PASSWORD = '188vip@2026';

const hash = (pwd) => crypto.createHash('sha256').update(String(pwd)).digest('hex');
const b64 = (s) => Buffer.from(s, 'utf8').toString('base64').replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');
const unb64 = (s) => {
  let t = s.replace(/-/g, '+').replace(/_/g, '/');
  while (t.length % 4) t += '=';
  return Buffer.from(t, 'base64').toString('utf8');
};

function createPlatform({ dataDir, secret }) {
  fs.mkdirSync(dataDir, { recursive: true, mode: 0o700 });
  const db = new DatabaseSync(path.join(dataDir, 'platform.sqlite'));
  db.exec(`
    CREATE TABLE IF NOT EXISTS tenants (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      code TEXT UNIQUE NOT NULL,
      name TEXT NOT NULL,
      db_file TEXT NOT NULL,
      status INTEGER NOT NULL DEFAULT 1,
      plan TEXT DEFAULT 'standard',
      contact TEXT, phone TEXT, remark TEXT,
      modules TEXT NOT NULL DEFAULT 'core,goods,material,prod,rd,fin,report',
      trial_end TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
    );
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      tenant_id INTEGER NOT NULL DEFAULT 0,
      username TEXT UNIQUE NOT NULL,
      password TEXT NOT NULL,
      real_name TEXT,
      role TEXT NOT NULL,
      phone TEXT, department TEXT,
      status INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
    );
  `);

  // 兼容旧库：补列
  const cols = db.prepare('PRAGMA table_info(tenants)').all().map(c => c.name);
  if (!cols.includes('modules')) db.exec("ALTER TABLE tenants ADD COLUMN modules TEXT NOT NULL DEFAULT 'core,goods,material,prod,rd,fin,report'");
  if (!cols.includes('trial_end')) db.exec('ALTER TABLE tenants ADD COLUMN trial_end TEXT');

  const tenantsDir = path.join(dataDir, 'tenants');
  fs.mkdirSync(tenantsDir, { recursive: true, mode: 0o700 });

  // 初始企业：承接原有 erp.sqlite（历史数据）
  if (!db.prepare('SELECT id FROM tenants').get()) {
    db.prepare('INSERT INTO tenants(code,name,db_file,status,plan,contact,remark,modules,trial_end) VALUES(?,?,?,?,?,?,?,?,?)')
      .run('zc', '188vip 生产总部', 'LEGACY', 1, 'paid', '', '系统初始企业，沿用原有生产数据库', ALL_MODULES, '');
  }
  if (!db.prepare("SELECT id FROM users WHERE role='super'").get()) {
    db.prepare('INSERT INTO users(tenant_id,username,password,real_name,role) VALUES(0,?,?,?,?)')
      .run('super', hash(process.env.ERP_SUPER_PASSWORD || DEFAULT_SUPER_PASSWORD), '平台超级管理员', 'super');
  }

  const T_COLS = 'id,code,name,db_file,status,plan,contact,phone,remark,modules,trial_end,created_at';
  const tenants = () => db.prepare('SELECT '+T_COLS+' FROM tenants ORDER BY id').all();
  const tenant = (id) => db.prepare('SELECT '+T_COLS+' FROM tenants WHERE id=?').get(Number(id));
  const tenantByCode = (code) => db.prepare('SELECT '+T_COLS+' FROM tenants WHERE code=?').get(String(code || ''));
  const modsOf = (t) => String((t && t.modules) || 'core').split(',').filter(Boolean);
  const trialEnded = (t) => !!t && t.plan !== 'paid' && !!t.trial_end && t.trial_end.slice(0, 10) < new Date().toISOString().slice(0, 10);
  const user = (id) => db.prepare('SELECT * FROM users WHERE id=?').get(Number(id));

  function sign(payload) {
    const body = b64(JSON.stringify(payload));
    const sig = crypto.createHmac('sha256', secret).update(body).digest('base64').replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');
    return body + '.' + sig;
  }
  function issue(u) {
    const t = tenant(u.tenant_id);
    return sign({
      uid: u.id, tid: u.tenant_id, u: u.username, r: u.role,
      exp: Date.now() + 7 * 864e5
    });
  }
  function verify(token) {
    if (typeof token !== 'string' || !token.includes('.')) return null;
    const [body, sig] = token.split('.');
    const expect = crypto.createHmac('sha256', secret).update(body).digest('base64').replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');
    if (sig !== expect) return null;
    let p;
    try { p = JSON.parse(unb64(body)); } catch { return null; }
    if (!p || p.exp < Date.now()) return null;
    const u = user(p.uid);
    if (!u || u.status !== 1 || u.role !== p.r) return null;
    if (u.tenant_id > 0) {
      const t = tenant(u.tenant_id);
      if (!t || t.status !== 1 || trialEnded(t)) return null;
      p.mods = modsOf(t); p.tenant = t.name; p.trial_end = t.trial_end || ''; p.plan = t.plan;
    }
    return { uid: u.id, username: u.username, role: u.role, tenant_id: u.tenant_id, real_name: u.real_name, mods: p.mods, tenant: p.tenant, trial_end: p.trial_end, plan: p.plan };
  }

  function usernameTaken(username) {
    return !!db.prepare('SELECT id FROM users WHERE username=?').get(username);
  }
  function login(username, password) {
    const u = db.prepare('SELECT * FROM users WHERE username=? AND status=1').get(String(username || '').trim());
    if (!u || u.password !== hash(password)) return { error: '账号或密码错误' };
    let t = null;
    if (u.tenant_id > 0) {
      t = tenant(u.tenant_id);
      if (!t || t.status !== 1) return { error: '该企业已被停用，请联系平台管理员' };
      if (trialEnded(t)) return { error: '试用期已结束，请联系平台管理员开通' };
    }
    return { token: issue(u), user: { id: u.id, username: u.username, real_name: u.real_name, role: u.role, tenant_id: u.tenant_id, tenant: t ? t.name : '', modules: t ? modsOf(t) : ALL_MODULES.split(',') } };
  }

  function createTenant({ company, username, password, real_name, phone, modules, trialDays, plan, remark }) {
    const code = 't' + crypto.randomBytes(3).toString('hex');
    const rel = path.join('tenants', code + '.sqlite');
    // 只有明确给了试用天数才走试用；否则按正式版（已付费）下发
    const useTrial = trialDays !== undefined && trialDays !== null && String(trialDays).trim() !== '';
    const days = useTrial ? (Math.max(0, Math.round(Number(trialDays))) || 0) : 0;
    const end = useTrial ? new Date(Date.now() + days * 864e5).toISOString().slice(0, 10) : '';
    const finalPlan = plan || (useTrial ? 'standard' : 'paid');
    const mods = (modules || ALL_MODULES.split(',')).filter(m => MODULE_KEYS.includes(m));
    const t = db.prepare('INSERT INTO tenants(code,name,db_file,status,plan,contact,phone,remark,modules,trial_end) VALUES(?,?,?,1,?,?,?,?,?,?)')
      .run(code, String(company).trim(), rel, finalPlan, String(real_name || ''), String(phone || ''), String(remark || '自助注册'), (mods.length ? mods : ['core']).join(','), finalPlan === 'paid' ? '' : end).lastInsertRowid;
    const u = db.prepare('INSERT INTO users(tenant_id,username,password,real_name,role,phone) VALUES(?,?,?,?,?,?)')
      .run(Number(t), String(username).trim(), hash(password), String(real_name || ''), 'admin', String(phone || '')).lastInsertRowid;
    return { tenant: tenant(Number(t)), userId: Number(u) };
  }

  function createUser(tenantId, { username, password, real_name, role, phone, department }) {
    const r = ROLES.includes(role) ? role : 'reader';
    return Number(db.prepare('INSERT INTO users(tenant_id,username,password,real_name,role,phone,department) VALUES(?,?,?,?,?,?,?)')
      .run(Number(tenantId), String(username).trim(), hash(password), String(real_name || ''), r, String(phone || ''), String(department || '')).lastInsertRowid);
  }

  function listTenantUsers(tenantId) {
    return db.prepare('SELECT id,username,real_name,role,phone,department,status,created_at FROM users WHERE tenant_id=? ORDER BY id').all(Number(tenantId));
  }

  function workspacePath(t) {
    if (t.db_file === 'LEGACY') return null; // 由 server 走原有 ERP_DB
    return path.join(dataDir, t.db_file);
  }

  function setModules(id, mods) {
    const clean = String(mods || '').split(',').filter(m => MODULE_KEYS.includes(m));
    db.prepare('UPDATE tenants SET modules=? WHERE id=?').run((clean.length ? clean : ['core']).join(','), Number(id));
    return tenant(id);
  }
  function endTrial(id) {
    db.prepare("UPDATE tenants SET trial_end=?, plan='standard' WHERE id=?").run(new Date(Date.now() - 864e5).toISOString().slice(0, 10), Number(id));
    return tenant(id);
  }
  function deleteTenant(id) {
    const t = tenant(Number(id));
    if (!t) return null;
    if (t.db_file === 'LEGACY') return false;
    db.prepare('DELETE FROM users WHERE tenant_id=?').run(Number(id));
    try { db.prepare('DELETE FROM upgrade_orders WHERE tenant_id=?').run(Number(id)); } catch (e) {}
    db.prepare('DELETE FROM tenants WHERE id=?').run(Number(id));
    try { const f = workspacePath(t); if (f && fs.existsSync(f)) fs.unlinkSync(f); } catch (e) {}
    return t;
  }
  function deleteUser(id) {
    const u = db.prepare('SELECT id,username,tenant_id FROM users WHERE id=?').get(Number(id));
    if (!u) return null;
    if (!u.tenant_id) return false;
    db.prepare('DELETE FROM users WHERE id=?').run(Number(id));
    return u;
  }
  function setPaid(id) {
    db.prepare("UPDATE tenants SET plan='paid', trial_end='' WHERE id=?").run(Number(id));
    return tenant(id);
  }
  function setUserStatus(id, status) {
    db.prepare('UPDATE users SET status=? WHERE id=?').run(Number(status) === 1 ? 1 : 0, Number(id));
    return db.prepare('SELECT id,username,status FROM users WHERE id=?').get(Number(id));
  }
  function setTrial(id, days) {
    const end = new Date(Date.now() + Math.max(0, Number(days) || 0) * 864e5).toISOString().slice(0, 10);
    db.prepare("UPDATE tenants SET trial_end=?, plan='standard' WHERE id=?").run(end, Number(id));
    return tenant(id);
  }
  function checkPassword(username, pwd) {
    const u = db.prepare('SELECT password FROM users WHERE username=?').get(String(username || ''));
    return !!u && u.password === hash(String(pwd || ''));
  }
  function setPassword(username, pwd) {
    const r = db.prepare('UPDATE users SET password=? WHERE username=?').run(hash(pwd), String(username));
    return r.changes > 0;
  }
  // ===== 收费：套餐 / 缴费渠道 / 升级订单 =====
  db.exec(`
    CREATE TABLE IF NOT EXISTS pay_plans (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      months INTEGER NOT NULL DEFAULT 12,
      price REAL NOT NULL DEFAULT 0,
      desc TEXT,
      status INTEGER NOT NULL DEFAULT 1,
      sort INTEGER NOT NULL DEFAULT 0
    );
    CREATE TABLE IF NOT EXISTS pay_channels (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      kind TEXT NOT NULL DEFAULT 'wechat',
      account TEXT,
      qr TEXT,
      note TEXT,
      status INTEGER NOT NULL DEFAULT 1,
      sort INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now','localtime')),
      updated_at TEXT
    );
    CREATE TABLE IF NOT EXISTS upgrade_orders (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      no TEXT UNIQUE NOT NULL,
      tenant_id INTEGER NOT NULL,
      tenant_name TEXT,
      plan_id INTEGER, plan_name TEXT, months INTEGER, amount REAL,
      channel_id INTEGER, channel_name TEXT,
      contact TEXT, note TEXT, holder TEXT,
      status TEXT NOT NULL DEFAULT 'pending',
      created_at TEXT NOT NULL DEFAULT (datetime('now','localtime')),
      declared_at TEXT, paid_at TEXT, operator TEXT
    );
  `);
  if (!db.prepare('SELECT id FROM pay_plans').get()) {
    const ins = db.prepare('INSERT INTO pay_plans(name,months,price,desc,status,sort) VALUES(?,?,?,?,1,?)');
    ins.run('正式版 · 1 年', 12, 980, '单企业独立数据库，全部模块，不限账号数', 10);
    ins.run('正式版 · 2 年', 24, 1680, '折合 70 元/月，含小版本免费升级', 20);
    ins.run('正式版 · 3 年', 36, 2280, '折合 63 元/月，含免费升级与优先支持', 30);
  }
  if (!db.prepare('SELECT id FROM pay_channels').get()) {
    db.prepare('INSERT INTO pay_channels(name,kind,account,qr,note,status,sort) VALUES(?,?,?,?,?,1,?)')
      .run('微信收款码（示例）', 'wechat', '请在综管后台填写收款人或账号', '/pay-demo-qr.png',
        '示例渠道：综管可在「收费设置」里替换为企业真实收款码', 10);
  }

  const plans = () => db.prepare('SELECT * FROM pay_plans ORDER BY sort,id').all();
  const plan = (id) => db.prepare('SELECT * FROM pay_plans WHERE id=?').get(Number(id));
  const channels = (onlyOn) => db.prepare('SELECT * FROM pay_channels' + (onlyOn ? ' WHERE status=1' : '') + ' ORDER BY sort,id').all();
  const channel = (id) => db.prepare('SELECT * FROM pay_channels WHERE id=?').get(Number(id));
  const CHANNEL_KINDS = ['wechat', 'alipay', 'bank', 'other'];

  function savePlan(id, b) {
    const p = plan(id); if (!p) return null;
    const num = (v, d, min) => { const n = Number(v); return Number.isFinite(n) && n >= (min || 0) ? n : d; };
    db.prepare('UPDATE pay_plans SET name=?,months=?,price=?,desc=?,status=? WHERE id=?').run(
      b.name !== undefined ? (String(b.name).trim() || p.name) : p.name,
      b.months !== undefined ? Math.max(1, Math.round(num(b.months, p.months, 1))) : p.months,
      b.price !== undefined ? num(b.price, p.price, 0) : p.price,
      b.desc !== undefined ? String(b.desc) : p.desc,
      b.status !== undefined ? (Number(b.status) === 1 ? 1 : 0) : p.status,
      Number(id));
    return plan(id);
  }
  function addChannel(b) {
    const r = db.prepare('INSERT INTO pay_channels(name,kind,account,qr,note,status,sort) VALUES(?,?,?,?,?,?,?)').run(
      String(b.name || '').trim() || '未命名渠道',
      CHANNEL_KINDS.includes(b.kind) ? b.kind : 'other',
      String(b.account || ''), String(b.qr || ''), String(b.note || ''),
      Number(b.status) === 0 ? 0 : 1, Number(b.sort) || 0);
    return channel(Number(r.lastInsertRowid));
  }
  function saveChannel(id, b) {
    const c = channel(id); if (!c) return null;
    db.prepare("UPDATE pay_channels SET name=?,kind=?,account=?,qr=?,note=?,status=?,sort=?,updated_at=datetime('now','localtime') WHERE id=?").run(
      b.name !== undefined ? (String(b.name).trim() || c.name) : c.name,
      b.kind !== undefined ? (CHANNEL_KINDS.includes(b.kind) ? b.kind : c.kind) : c.kind,
      b.account !== undefined ? String(b.account) : c.account,
      b.qr !== undefined ? String(b.qr) : c.qr,
      b.note !== undefined ? String(b.note) : c.note,
      b.status !== undefined ? (Number(b.status) === 1 ? 1 : 0) : c.status,
      b.sort !== undefined ? (Number(b.sort) || 0) : c.sort,
      Number(id));
    return channel(id);
  }
  function delChannel(id) {
    const c = channel(id); if (!c) return null;
    db.prepare('DELETE FROM pay_channels WHERE id=?').run(Number(id));
    return c;
  }
  const upgradeOrder = (id) => db.prepare('SELECT * FROM upgrade_orders WHERE id=?').get(Number(id));
  const upgradeOrderByNo = (no) => db.prepare('SELECT * FROM upgrade_orders WHERE no=?').get(String(no || ''));
  const upgradeOrders = (tenantId) => tenantId
    ? db.prepare('SELECT * FROM upgrade_orders WHERE tenant_id=? ORDER BY id DESC').all(Number(tenantId))
    : db.prepare('SELECT * FROM upgrade_orders ORDER BY id DESC').all();
  function createUpgradeOrder({ tenant: t, plan: p, channel: c, contact, note }) {
    const no = 'UP' + new Date().toISOString().slice(0, 10).replace(/-/g, '') + '-' + crypto.randomBytes(2).toString('hex').toUpperCase();
    const r = db.prepare('INSERT INTO upgrade_orders(no,tenant_id,tenant_name,plan_id,plan_name,months,amount,channel_id,channel_name,contact,note,status) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)')
      .run(no, t.id, t.name, p.id, p.name, p.months, p.price, c.id, c.name, String(contact || ''), String(note || ''), 'pending');
    return upgradeOrder(Number(r.lastInsertRowid));
  }
  function declareOrder(id, { holder, note }) {
    const o = upgradeOrder(id); if (!o) return null;
    if (o.status !== 'pending') return o;
    db.prepare("UPDATE upgrade_orders SET holder=?,note=?,declared_at=datetime('now','localtime') WHERE id=?").run(String(holder || ''), String(note !== undefined ? note : o.note || ''), Number(id));
    return upgradeOrder(id);
  }
  function confirmOrder(id, operator) {
    const o = upgradeOrder(id); if (!o || o.status !== 'pending') return null;
    const t = tenant(o.tenant_id); if (!t) return null;
    const today = new Date().toISOString().slice(0, 10);
    const base = (t.trial_end && String(t.trial_end).slice(0, 10) > today) ? new Date(String(t.trial_end).slice(0, 10) + 'T00:00:00Z') : new Date(today + 'T00:00:00Z');
    const endDate = new Date(base.getTime());
    endDate.setUTCMonth(endDate.getUTCMonth() + Math.max(1, Number(o.months) || 12));
    const end = endDate.toISOString().slice(0, 10);
    db.prepare("UPDATE tenants SET plan='paid', trial_end=? WHERE id=?").run(end, o.tenant_id);
    db.prepare("UPDATE upgrade_orders SET status='paid',paid_at=datetime('now','localtime'),operator=? WHERE id=?").run(String(operator || ''), Number(id));
    return { order: upgradeOrder(id), tenant: tenant(o.tenant_id) };
  }
  function rejectOrder(id, operator, reason) {
    const o = upgradeOrder(id); if (!o || o.status !== 'pending') return null;
    db.prepare("UPDATE upgrade_orders SET status='rejected',operator=?,note=? WHERE id=?").run(
      String(operator || ''), [o.note, reason ? ('驳回原因：' + String(reason)) : ''].filter(Boolean).join(' | '), Number(id));
    return upgradeOrder(id);
  }
  return {
    db, tenants, tenant, tenantByCode, user, login, verify, issue, createTenant, createUser,
    listTenantUsers, usernameTaken, workspacePath, tenantsDir, hash, ROLES, ROLE_NAMES,
    MODULES, MODULE_KEYS, ALL_MODULES, TRIAL_DAYS, modsOf, trialEnded, setModules, endTrial, setTrial, setPaid, setUserStatus, deleteTenant, deleteUser, setPassword, checkPassword,
    plans, plan, channels, channel, savePlan, addChannel, saveChannel, delChannel,
    upgradeOrder, upgradeOrderByNo, upgradeOrders, createUpgradeOrder, declareOrder, confirmOrder, rejectOrder, CHANNEL_KINDS
  };
}

module.exports = { createPlatform, ROLES, ROLE_NAMES, MODULES, MODULE_KEYS, ALL_MODULES, TRIAL_DAYS };
