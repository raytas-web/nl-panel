// Next Level panel — direct mode: the page talks to the Realtime Database itself with a personal token (?t=...).
// No Telegram, no M2 relay. What a token may do is enforced by the database rules (staff/<uid>/perms).
// Exposes window.NLDirect = { ok, uid, get(path), send(pc, action, minutes, text) -> id }
(function () {
  const qp = new URLSearchParams(location.search), hp = new URLSearchParams(location.hash.slice(1));
  const TOK = qp.get('t') || hp.get('t') || '';
  if (!/^[\w-]+\.[\w-]+\.[\w-]+$/.test(TOK)) { window.NLDirect = { ok: false }; return; }
  let claims = {};
  try { claims = JSON.parse(decodeURIComponent(escape(atob(TOK.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))))); } catch (e) {}
  const UID = (claims.d || {}).uid || '';
  const DB = (qp.get('db') || 'https://nextlevel-7f200-default-rtdb.firebaseio.com').replace(/\/$/, '');
  const SELF_PC = 'M2';
  const ALL = ['time', 'power', 'money', 'shots', 'logs', 'reserve', 'update', 'prices', 'alerts', 'music'];
  const ACTP = { start: 'time', add: 'time', end: 'time', msg: 'time', pause: 'time', resume: 'time', restart: 'power', shutdown: 'power', wake: 'power', lock: 'power', unlock: 'power', logout: 'power',
                 shot: 'shots', reserve: 'reserve', killgame: 'power', steamre: 'power', freeacc: 'power', unreserve: 'reserve', prices: 'prices', publish: 'update', stopupd: 'update', music: 'music', launch: 'time', showimg: 'time' };
  const ACT_AR = { start: 'بدء جلسة', add: 'إضافة وقت', end: 'إنهاء الجلسة', msg: 'رسالة', logout: 'طلوع ستيم', restart: 'إعادة تشغيل', shutdown: 'إطفاء', wake: 'تشغيل',
                   pause: 'إيقاف الوقت', resume: 'تكملة الوقت', lock: 'قفل', unlock: 'فتح القفل', shot: 'صورة الشاشة', reserve: 'حجز', unreserve: 'إلغاء الحجز', prices: 'الأسعار', music: 'الأغاني', launch: 'تشغيل', showimg: 'صورة على الشاشة', killgame: 'تسكير اللعبة العالكة', steamre: 'إعادة تشغيل ستيم', freeacc: 'تحرير حساب' };

  const pad = n => String(n).padStart(2, '0');
  const dayKey = d => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
  const today0 = () => { const d = new Date(); d.setHours(0, 0, 0, 0); return d; };
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const newId = () => Math.random().toString(16).slice(2, 10) + Date.now().toString(16);
  const stamp = () => { const d = new Date(); return dayKey(d) + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes()); };

  async function fb(path, opt) {
    opt = opt || {};
    const init = { method: opt.method || 'GET', cache: 'no-store' };
    if (opt.body !== undefined) { init.body = JSON.stringify(opt.body); init.headers = { 'Content-Type': 'application/json' }; }
    const r = await fetch(DB + '/' + path + '.json?auth=' + TOK + (opt.q || ''), init);
    if (!r.ok) { const e = new Error(String(r.status)); e.status = r.status; throw e; }
    return r.json();
  }
  const tryFb = async (path, opt) => { try { return await fb(path, opt); } catch (e) { return null; } };

  // ---------- state ----------
  const D = { covers: {}, shots: null, me: null, gone: false, pcs: [], pcsRaw: {}, income: null, upd: null, staff: null, prices: '', res: null, shot: null, at: {}, rep: null, log: null };
  const due = (k, sec) => { const n = Date.now(); if (!D.at[k] || n - D.at[k] >= sec * 1000) { D.at[k] = n; return true; } return false; };
  const perms = () => !D.me ? [] : (D.me.owner ? ALL.slice() : String(D.me.perms || '').split(',').map(s => s.trim()).filter(Boolean));
  const can = p => D.me && (D.me.owner || perms().indexOf(p) >= 0);
  const natKey = n => { const m = /^([A-Za-z]*)(\d*)/.exec(n) || ['', '', '']; return ({ M: '0', E: '1' }[m[1]] || '2') + m[1] + String(parseInt(m[2] || '0', 10)).padStart(3, '0') + n; };
  const online = v => Date.now() - (+v.seen || 0) < 90000;

  async function refreshMe() {
    let me = null;
    try { me = await fb('staff/' + UID); } catch (e) { if (e.status === 401) me = null; else return; }
    if (!me) { D.gone = true; return; }
    D.me = me; D.gone = false;
  }
  async function refreshPcs() {
    const node = await fb('pcs') || {};
    D.pcsRaw = node;
    D.pcs = Object.keys(node).map(k => { const v = node[k] || {}; return { key: k, name: v.name || k, status: v.status || '', game: v.game || '', remaining: +v.remaining || 0, online: online(v), version: String(v.version || '').split(/\s/)[0], mac: v.mac || '',
        gt: v.gt == null ? -1 : +v.gt, gu: v.gu == null ? -1 : +v.gu, cu: v.cu == null ? -1 : +v.cu, dl: v.dl || '', cv: v.cv || '' }; })
      .sort((a, b) => natKey(a.name) < natKey(b.name) ? -1 : 1);
  }
  const recCache = {};
  async function dayRecords(d) {
    const k = dayKey(d), old = d < addDays(today0(), -1);
    const c = recCache[k];
    if (c && (old || Date.now() - c.at < 25000)) return c.list;
    const node = await tryFb('income/' + k);
    const list = node ? Object.keys(node).map(x => node[x]) : [];
    recCache[k] = { at: Date.now(), list };
    return list;
  }
  async function rangeRecords(from, to) {   // one request for many days
    const q = '&orderBy=' + encodeURIComponent('"$key"') + '&startAt=' + encodeURIComponent('"' + dayKey(from) + '"') + '&endAt=' + encodeURIComponent('"' + dayKey(to) + '"');
    const node = await tryFb('income', { q }) || {};
    for (const k of Object.keys(node)) { const v = node[k] || {}; recCache[k] = { at: Date.now(), list: Object.keys(v).map(x => v[x]) }; }
  }
  function incomeData(list) {
    let sum = 0, mins = 0, open = 0, count = 0; const pcSum = {}, g = {};
    for (const r of list) {
      count++; const price = +r.price || 0; sum += price; mins += +r.minutes || 0; if (r.open) open++;
      if (r.pc) pcSum[r.pc] = (pcSum[r.pc] || 0) + price;
      for (let n of String(r.game || '').split('،')) { n = n.trim(); if (n) g[n] = (g[n] || 0) + 1; }
    }
    const top = (o, n) => Object.keys(o).map(k => [k, o[k]]).sort((a, b) => b[1] - a[1]).slice(0, n);
    return { sum, count, open, hours: Math.round(mins / 6) / 10, byPc: top(pcSum, 8), games: top(g, 6) };
  }
  async function periodReport(days) {
    const t0 = today0(); const daily = [], hours = new Array(24).fill(0), g = {}, staff = {}, pcs = {};
    let sum = 0, cnt = 0, mins = 0, prev = 0;
    for (let i = days - 1; i >= 0; i--) {
      const d = addDays(t0, -i); let ds = 0;
      for (const r of await dayRecords(d)) {
        const p = +r.price || 0, m = +r.minutes || 0; ds += p; cnt++; mins += m;
        for (let n of String(r.game || '').split('،')) { n = n.trim(); if (n) g[n] = (g[n] || 0) + 1; }
        const by = r.by || '—'; staff[by] = staff[by] || [0, 0]; staff[by][0]++; staff[by][1] += p;
        if (r.pc) pcs[r.pc] = (pcs[r.pc] || 0) + p;
        if (r.start) { let st = new Date(+r.start), left = Math.min(m, 1440); while (left > 0) { const room = 60 - st.getMinutes(), take = Math.min(room, left); hours[st.getHours()] += take; left -= take; st = new Date(st.getTime() + take * 60000); } }
      }
      daily.push([pad(d.getMonth() + 1) + '-' + pad(d.getDate()), ds]); sum += ds;
    }
    for (let i = 2 * days - 1; i >= days; i--) for (const r of await dayRecords(addDays(t0, -i))) prev += +r.price || 0;
    const top = (o, n) => Object.keys(o).map(k => [k, o[k]]).sort((a, b) => b[1] - a[1]).slice(0, n);
    return { days, sum, prev, count: cnt, hours: Math.round(mins / 6) / 10, daily, peak: hours.map(h => Math.round(h / 60 / days * 100) / 100), games: top(g, 8),
             staff: Object.keys(staff).map(k => [k, staff[k][0], staff[k][1]]).sort((a, b) => b[2] - a[2]).slice(0, 10), pcs: top(pcs, 40) };
  }
  async function refreshUpdate() {
    const a = await tryFb('app') || {}, rel = await tryFb('releases') || {};
    const vkey = t => String(t).replace(/^v/, '').split('.').map(x => String(parseInt(x, 10) || 0).padStart(5, '0')).join('.');
    const list = Object.keys(rel).map(k => rel[k]).filter(r => r && r.sha && r.url).sort((x, y) => vkey(y.tag) < vkey(x.tag) ? -1 : 1).slice(0, 6);
    D.releases = list;
    D.upd = { version: a.version || '', pcs: a.pcs || '', force: a.force || '', time: a.time || '', releases: list.map(r => r.tag) };
  }
  async function refreshStaff() {
    const st = await tryFb('staff') || {}, inv = await tryFb('invites') || {}, al = await tryFb('settings/alerts');
    D.staff = {
      users: Object.keys(st).filter(k => !st[k].owner).map(k => ({ id: k, name: st[k].name, perms: String(st[k].perms || '').split(',').filter(Boolean), joined: st[k].joined || '' })).sort((a, b) => a.name < b.name ? -1 : 1),
      invites: Object.keys(inv).filter(k => !inv[k].opened).map(k => ({ code: k, name: inv[k].name, perms: String(inv[k].perms || '').split(',').filter(Boolean), link: inv[k].link || '' })),
      alerts: al || { ending: true, drop: true, full: true, badlogin: true, nightly: '03:00' }, prices: D.prices, all: ALL };
  }
  async function problemList() {
    let items = [];
    for (const d of [today0(), addDays(today0(), -1), addDays(today0(), -2)]) {
      const node = await tryFb('problems/' + dayKey(d));
      if (node) items = items.concat(Object.keys(node).map(k => node[k]));
    }
    return items.sort((a, b) => (+b.t || 0) - (+a.t || 0)).slice(0, 150).map(x => [+x.t || 0, x.pc || '', x.k || '', x.a || '']);
  }
  async function activityList() {
    let items = [];
    for (const d of [today0(), addDays(today0(), -1)]) {
      const node = await tryFb('activity/' + dayKey(d));
      if (node) items = items.concat(Object.keys(node).map(k => node[k]));
      if (items.length >= 80) break;
    }
    return items.sort((a, b) => (+b.t || 0) - (+a.t || 0)).slice(0, 80).map(x => [+x.t || 0, x.u || '', x.a || '']);
  }

  async function getState() {
    if (!D.me || due('me', 30)) await refreshMe();
    if (D.gone) { const e = new Error('401'); throw e; }
    await refreshPcs();
    if (can('money') && (due('income', 20) || !D.income)) D.income = { today: incomeData(await dayRecords(new Date())), yesterday: incomeData(await dayRecords(addDays(today0(), -1))) };
    if (can('update') && (due('upd', 15) || !D.upd)) await refreshUpdate();
    if (due('prices', 30) || D.prices === '') D.prices = (await tryFb('settings/prices')) || '';
    if (D.me.owner && (due('staff', 8) || !D.staff)) await refreshStaff();
    const s = { t: Date.now(), me: { name: D.me.name, owner: !!D.me.owner, perms: perms() }, pcs: D.pcs };
    if (can('money')) s.income = D.income;
    if (can('update')) s.update = D.upd;
    if (D.me.owner) s.staff = D.staff;
    if (can('prices')) s.prices = D.prices;
    return s;
  }
  async function get(path) {
    if (path === '/state') return getState();
    if (path === '/res') return D.res;
    if (path === '/shot') return D.shot;
    if (path === '/shots') return D.shots;
    if (path === '/rep') {
      if (!can('money')) return null;
      if (!D.rep || due('rep', 90)) { await rangeRecords(addDays(today0(), -59), new Date()); D.rep = { t: Date.now(), w: await periodReport(7), m: await periodReport(30) }; }
      return D.rep;
    }
    if (path === '/music') { if (!can('music')) return null; return { M: await tryFb('music/M'), E: await tryFb('music/E') }; }
    if (path.indexOf('/games/') === 0) { const g = await tryFb('pcgames/' + path.slice(7).replace(/[^\w-]/g, '')); return g && g.list ? g.list : ''; }
    if (path.indexOf('/cover/') === 0) {
      const id = path.slice(7).replace(/[^a-f0-9]/g, '');
      if (!id) return null;
      if (!(id in D.covers)) { const img = await tryFb('covers/' + id + '/img'); D.covers[id] = img || ''; }
      return D.covers[id];
    }
    if (path.indexOf('/hist/') === 0) {
      if (!can('logs')) return null;
      const node = await tryFb('history/' + dayKey(new Date()) + '/' + path.slice(6).replace(/[^\w-]/g, '')) || {};
      return Object.keys(node).map(k => node[k]).filter(x => x && x.t).sort((a, b) => b.t - a.t).map(x => [+x.t, String(x.a || '')]);
    }
    if (path === '/acc') { if (!can('power')) return null; return await tryFb('accview'); }
    if (path.indexOf('/live/') === 0) { if (!can('shots')) return null; return await liveShot(path.slice(6).replace(/[^\w-]/g, '')); }
    if (path === '/prob') { if (!can('logs')) return null; if (!D.prob || due('prob', 10)) D.prob = { t: Date.now(), items: await problemList() }; return D.prob; }
    if (path === '/log') { if (!can('logs')) return null; if (!D.log || due('log', 15)) D.log = { t: Date.now(), items: await activityList() }; return D.log; }
    return null;
  }

  // ---------- commands ----------
  async function logAct(what) {
    const n = new Date(), k = pad(n.getHours()) + pad(n.getMinutes()) + pad(n.getSeconds()) + String(n.getMilliseconds()).padStart(3, '0') + '_app';
    try { await fb('activity/' + dayKey(n) + '/' + k, { method: 'PUT', body: { t: Date.now(), u: String(D.me.name || '').slice(0, 40), a: String(what).slice(0, 300) } }); } catch (e) {}
  }
  async function postCtl(key, action, minutes, text) {
    const id = newId();
    await fb('commands/ctl/' + key, { method: 'PUT', body: { id, action, minutes: minutes | 0, text: text || '', at: { '.sv': 'timestamp' }, done: '', result: '' } });
    return id;
  }
  async function waitCtl(key, id, sec) {
    const end = Date.now() + sec * 1000;
    while (Date.now() < end) { await sleep(450); const c = await tryFb('commands/ctl/' + key); if (c && c.done === id) return String(c.result || ''); }
    return null;
  }
  async function doWake(targets) {
    const macs = targets.filter(p => p.mac).map(p => p.mac);
    if (!macs.length) return 'ماكو عنوان شبكة محفوظ لهذي الأجهزة بعد.';
    await fb('commands/wake', { method: 'PUT', body: { id: newId(), at: Date.now(), macs: macs.join(',') } });
    return '⚡ انرسلت إشارة التشغيل لـ ' + macs.length + ' جهاز. إذا Wake-on-LAN مفعّل بالبايوس ينشغلون خلال دقيقة.';
  }
  async function doOne(key, action, minutes, text) {
    if (action === 'wake') { logAct('تشغيل ' + key); return doWake(D.pcs.filter(p => p.key === key)); }
    if (action === 'start' && !text) text = D.me.name;
    const id = await postCtl(key, action, minutes, text);
    const r = await waitCtl(key, id, 15);
    const what = (ACT_AR[action] || action) + (minutes ? ' ' + minutes + ' د' : '') + ' على ' + key;
    if (r !== null) { logAct(what + ' ← ' + r); return '✅ ' + key + ': ' + r; }
    logAct(what + ' (ما رد)'); return '⏳ ' + key + ' ما رد خلال 15 ثانية (يمكن مطفي). الأمر يتنفذ إذا رجع خلال دقيقتين.';
  }
  async function doAll(action, force, grp, text) {
    await refreshPcs();
    let pcs = D.pcs; if (grp) pcs = pcs.filter(p => p.name.indexOf(grp) === 0);
    const where = grp ? 'قسم ' + grp : 'كل الأجهزة';
    const isBusy = p => p.online && (p.status === 'session' || p.status === 'playing');
    if (action === 'wake') { logAct('تشغيل ' + where); return doWake(pcs.filter(p => !p.online)); }
    let targets, skipped = [];
    if (action === 'restart' || action === 'shutdown') {
      targets = pcs.filter(p => p.online && p.key !== SELF_PC && p.name !== SELF_PC);
      skipped = targets.filter(p => isBusy(p) && !force);
      targets = targets.filter(p => force || !isBusy(p));
      text = force ? 'force' : '';
    } else if (action === 'msg' || action === 'pause' || action === 'resume') targets = pcs.filter(isBusy);
    else targets = pcs.filter(p => p.online);
    if (!targets.length) return 'ماكو أجهزة ينطبق عليها الأمر (' + where + ').';
    const ids = {};
    await Promise.all(targets.map(async p => { try { ids[p.key] = await postCtl(p.key, action, 0, text); } catch (e) {} }));
    let ok = 0; const end = Date.now() + 10000;
    while (Date.now() < end) {
      await sleep(800);
      const all = await tryFb('commands/ctl') || {};
      ok = Object.keys(ids).filter(k => all[k] && all[k].done === ids[k]).length;
      if (ok === Object.keys(ids).length) break;
    }
    let t = (ACT_AR[action] || action) + ' (' + where + '): وصل لـ ' + ok + ' من ' + targets.length + ' جهاز.';
    if (skipped.length) t += '\nتركت ' + skipped.length + ' بيها زبائن: ' + skipped.map(p => p.name).join('، ');
    if (action === 'restart' || action === 'shutdown') t += '\n(' + SELF_PC + ' ما تنطفي من هنا.)';
    logAct((ACT_AR[action] || action) + ' ' + where + (force ? ' (حتى اللي بيها زبائن)' : '') + ' ← ' + ok + '/' + targets.length);
    return t;
  }
  async function doShot(key) {
    const before = await tryFb('shots/' + key + '/at');
    const r = await doOne(key, 'shot', 0, '');
    for (let i = 0; i < 20; i++) {
      await sleep(800);
      const sh = await tryFb('shots/' + key);
      if (sh && sh.img && sh.at !== before) { D.shot = { id: newId(), pc: key, at: +sh.at, img: sh.img }; return '📸 صورة ' + key + ' وصلت'; }
    }
    return r + '\n(الصورة ما وصلت)';
  }
  // أمر واحد على أجهزة محددة (#M1,M3,E5): يرجع نتيجة كل جهاز
  async function doMany(keys, act, min, text) {
    keys = keys.map(k => k.trim()).filter(k => /^[\w-]{1,20}$/.test(k)).filter((k, i, a) => a.indexOf(k) === i).slice(0, 60);
    if (!keys.length) return 'ما محدد أي جهاز';
    await refreshPcs();
    const byKey = k => D.pcs.find(p => p.key === k) || { key: k, name: k };
    const nm = k => byKey(k).name;
    if (act === 'wake') { logAct('تشغيل ' + keys.map(nm).join('، ')); return doWake(keys.map(byKey).filter(p => !p.online)); }
    if (act === 'shot') {
      const items = await Promise.all(keys.map(async k => {
        const before = await tryFb('shots/' + k + '/at');
        try { await postCtl(k, 'shot', 0, ''); } catch (e) { return { pc: nm(k), at: 0, img: '' }; }
        for (let i = 0; i < 25; i++) { await sleep(900); const sh = await tryFb('shots/' + k); if (sh && sh.img && sh.at !== before) return { pc: nm(k), at: +sh.at, img: sh.img }; }
        return { pc: nm(k), at: 0, img: '' };
      }));
      D.shots = { id: newId(), items };
      const n = items.filter(x => x.img).length;
      logAct('صور شاشات ' + keys.map(nm).join('، ') + ' ← ' + n + '/' + keys.length);
      return 'SHOTS|📸 وصلت ' + n + ' من ' + keys.length + ' صورة';
    }
    let skipped = [];
    if (act === 'restart' || act === 'shutdown') { skipped = keys.filter(k => k === SELF_PC || nm(k) === SELF_PC); keys = keys.filter(k => skipped.indexOf(k) < 0); }
    if (act === 'start' && !text) text = D.me.name;
    const ids = {};
    await Promise.all(keys.map(async k => { try { ids[k] = await postCtl(k, act, min, text); } catch (e) {} }));
    const res = {}, end = Date.now() + 15000;
    while (Date.now() < end && Object.keys(res).length < Object.keys(ids).length) {
      await sleep(800);
      const all = await tryFb('commands/ctl') || {};
      Object.keys(ids).forEach(k => { if (all[k] && all[k].done === ids[k]) res[k] = String(all[k].result || ''); });
    }
    const ok = Object.keys(res).length;
    const lines = keys.map(k => (k in res ? '✅ ' : '⏳ ') + nm(k) + ': ' + (k in res ? res[k] : ids[k] ? 'ما رد (يمكن مطفي)' : 'الأمر ما وصل'));
    skipped.forEach(k => lines.push('⛔ ' + nm(k) + ': ما تنطفي من هنا'));
    logAct((ACT_AR[act] || act) + (min ? ' ' + min : '') + ' على ' + keys.map(nm).join('، ') + ' ← ' + ok + '/' + keys.length);
    return 'MANY|' + (ACT_AR[act] || act) + ': رد ' + ok + ' من ' + keys.length + '\n' + lines.join('\n');
  }
  // بث شبه مباشر: صورة جديدة كل ما ينطلب، بدون ما ينكتب بالسجل
  async function liveShot(key) {
    const before = await tryFb('shots/' + key + '/at');
    try { await postCtl(key, 'shot', 0, ''); } catch (e) { return null; }
    for (let i = 0; i < 14; i++) {
      await sleep(450);
      const at = await tryFb('shots/' + key + '/at');
      if (at && at !== before) { const sh = await tryFb('shots/' + key); if (sh && sh.img) return { at: +sh.at, img: sh.img }; }
    }
    return null;
  }
  // تحرير حساب: يروح للجهاز الماسكه إذا شغال، وإلا لأي جهاز شغال
  async function doFreeAcc(id) {
    const acc = await tryFb('accview/' + id) || {};
    await refreshPcs();
    const on = D.pcs.filter(p => p.online);
    const holder = on.find(p => p.name === acc.u || p.key === acc.u);
    const target = holder || on.find(p => p.key === SELF_PC) || on[0];
    if (!target) return 'ماكو جهاز شغال ينفذ الأمر';
    const r = await doOne(target.key, 'freeacc', 0, id);
    logAct('حرر حساب ' + (acc.l || id));
    return r.replace(/^✅ [^:]+: /, '');
  }
  async function putImage(b64) { await fb('media/show/' + UID, { method: 'PUT', body: { img: b64, at: Date.now() } }); }
  async function doPrices(text) {
    let o; try { o = JSON.parse(text); } catch (e) { return 'الأسعار مو صحيحة'; }
    if (!(o.h >= 0)) return 'سعر الساعة مو صحيح';
    await fb('settings/prices', { method: 'PUT', body: text }); D.prices = text;
    const r = await doAll('prices', false, '', text);
    logAct('غيّر الأسعار: الساعة ' + o.h);
    return r;
  }
  async function doUpdate(action, text) {
    if (action === 'stopupd') { await fb('app', { method: 'PATCH', body: { pcs: '-', force: '', time: stamp() } }); D.at.upd = 0; logAct('وگف نشر التحديث'); return '⏸ وگف النشر: ماكو جهاز ينزّل التحديث هسه.'; }
    const parts = String(text).split('|'); if (parts.length < 2) return 'الطلب ناقص';
    const ver = parts[0].trim(), pcs = parts[1].trim(), force = parts[2] === '1';
    if (!/^(all|[A-Za-z0-9-]+(,[A-Za-z0-9-]+)*)$/.test(pcs)) return 'قائمة الأجهزة مو صحيحة';
    await refreshUpdate();
    const r = (D.releases || []).find(x => x.tag === ver); if (!r) return 'ما لگيت النسخة ' + ver;
    await fb('app', { method: 'PATCH', body: { version: r.tag, url: r.url, sha256: r.sha, pcs: pcs === 'all' ? '' : pcs, force: !force ? '' : (pcs === 'all' ? 'all' : pcs), time: stamp() } });
    D.at.upd = 0;
    const n = pcs === 'all' ? 'كل الأجهزة' : pcs.split(',').length + ' جهاز';
    logAct('نشر ' + r.tag + ' لـ ' + n + (force ? ' (إجباري)' : ''));
    return '🚀 انشر ' + r.tag + ' لـ ' + n + '.' + (force ? '\nإجباري: اللي بيها زبائن تتحدث بين الألعاب ويرجع وقتهم.' : '\nاللي بيها زبائن تتحدث بعد ما تخلص الجلسة.');
  }
  // Music: the DJ for section M runs on M2 (always on); for E on an E PC that's on. A room keeps its host while it is on.
  async function doMusic(text) {
    let o; try { o = JSON.parse(text); } catch (e) { return 'الطلب مو صحيح'; }
    const sec = o.sec === 'E' ? 'E' : 'M', room = /^R[1-6]$/.test(o.room) ? o.room : '';
    if (!room) return 'اختار غرفة';
    await refreshPcs();
    const inSec = D.pcs.filter(p => p.online && p.name.indexOf(sec) === 0);
    const cur = await tryFb('music/' + sec + '/' + room + '/host');
    let host = inSec.find(p => p.key === cur || p.name === cur);
    if (!host && (o.op === 'now' || o.op === 'add')) {
      const rooms = await tryFb('music/' + sec) || {};
      const used = Object.keys(rooms).map(k => rooms[k] && rooms[k].status !== 'idle' && rooms[k].host).filter(Boolean);
      host = inSec.find(p => used.indexOf(p.key) >= 0)
        || (sec === 'M' && inSec.find(p => p.key === SELF_PC))
        || inSec.find(p => p.status === 'idle') || inSec[0];
    }
    if (!host) return o.op === 'now' || o.op === 'add' ? 'ماكو جهاز شغال بقسم ' + sec + ' يبث الأغاني' : 'ماكو أغنية شغالة بهاي الغرفة';
    const r = await doOne(host.key, 'music', 0, JSON.stringify({ room, op: o.op, q: o.q || '', vol: o.vol | 0 }));
    return r.replace(/^✅ [^:]+: /, '');
  }
  const permsOf = s => String(s || '').split(',').map(x => x.trim()).filter(x => ALL.indexOf(x) >= 0).filter((x, i, a) => a.indexOf(x) === i).join(',');
  async function doStaff(action, text) {
    if (!D.me.owner) return 'بس المالك يگدر يدير الموظفين';
    D.at.staff = 0;
    if (action === 'invite') {
      const i = String(text).indexOf('|'), name = String(text).slice(0, i).trim(), ps = permsOf(String(text).slice(i + 1));
      if (!name || name.length > 30) return 'اكتب اسم الموظف';
      const code = 'nl' + Math.random().toString(16).slice(2, 12).padEnd(10, '0');
      await fb('invites/' + code, { method: 'PUT', body: { name, perms: ps, at: Date.now(), by: UID } });
      logAct('دعا موظف: ' + name);
      for (let k = 0; k < 40; k++) { await sleep(700); const l = await tryFb('invites/' + code + '/link'); if (l) return 'INVITE|' + l; }
      return 'الدعوة انحفظت. الرابط يطلع بقائمة الدعوات أول ما يجهز (يحتاج حاسبة M2 شغالة).';
    }
    if (action === 'perms') {
      const [id, ps] = String(text).split('|'); const u = await tryFb('staff/' + id);
      if (!u || u.owner) return 'ما لگيت الموظف';
      await fb('staff/' + id + '/perms', { method: 'PUT', body: permsOf(ps) }); logAct('غيّر صلاحيات ' + u.name);
      return '✅ تحدثت صلاحيات ' + u.name;
    }
    if (action === 'remove') {
      const u = await tryFb('staff/' + text);
      if (u && !u.owner) { await fb('staff/' + text, { method: 'DELETE' }); logAct('شال الموظف ' + u.name); return '🗑 انشال ' + u.name + ' (رابطه ما يشتغل بعد)'; }
      const inv = await tryFb('invites/' + text);
      if (inv) { if (inv.uid) await tryFb('staff/' + inv.uid, { method: 'DELETE' }); await fb('invites/' + text, { method: 'DELETE' }); return 'انلغت الدعوة'; }
      return 'ما لگيته';
    }
    if (action === 'alerts') {
      let o; try { o = JSON.parse(text); } catch (e) { return 'الإعدادات مو صحيحة'; }
      const v = { ending: !!o.ending, drop: !!o.drop, full: !!o.full, badlogin: !!o.badlogin, nightly: /^\d{1,2}:\d{2}$/.test(o.nightly || '') ? o.nightly : '' };
      await fb('settings/alerts', { method: 'PUT', body: v }); return '✅ انحفظت إعدادات التنبيهات';
    }
    return 'أمر مو معروف';
  }
  async function run(pc, act, min, text) {
    try {
      if (pc === '*staff') return await doStaff(act, text);
      const need = ACTP[act]; if (!need) return 'أمر مو معروف';
      if (!can(need)) return '⛔ ما عندك صلاحية لهذا';
      if (pc === '*upd') return await doUpdate(act, text);
      if (pc === '*music') return await doMusic(text);
      if (pc === '*acc') return await doFreeAcc(String(text).replace(/[^\w-]/g, ''));
      if (pc[0] === '#') return await doMany(pc.slice(1).split(','), act, min, text);
      if (act === 'prices') return await doPrices(text);
      const m = /^\*([ME]?)$/.exec(pc);
      if (m) return await doAll(act, text === 'force', m[1], (act === 'restart' || act === 'shutdown') ? '' : text);
      if (act === 'shot') return await doShot(pc);
      return await doOne(pc, act, min, text);
    } catch (e) { return e.status === 401 ? '⛔ ما عندك صلاحية لهذا' : 'صار خطأ، جرب مرة ثانية'; }
  }
  function send(pc, action, minutes, text) {
    const id = newId();
    run(pc, action, minutes | 0, text || '').then(t => { D.res = { id, text: t }; if (window.NLDirect.onRes) window.NLDirect.onRes(); });
    return id;
  }
  window.NLDirect = { ok: true, uid: UID, db: DB, get, send, putImage };
})();
