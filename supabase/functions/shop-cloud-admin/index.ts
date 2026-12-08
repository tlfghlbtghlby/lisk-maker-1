// دالة Supabase Edge: إدارة سحابات المحلات المستقلة (للمدير فقط).
// - save_token : يحفظ رمز وصول (Access Token) لمشروع Supabase الخاص بمحل (بعد التحقق منه).
// - status     : يعرض إصدار هيكل قاعدة كل محل مقابل آخر إصدار.
// - apply      : يرفع التعديلات المعلّقة (shop_schema_migrations) على كل المحلات (أو محل واحد). إن لم يوجد شيء يقول ذلك.
// - delete_token: يحذف الرمز المحفوظ.
// الحماية: كل طلب يلزمه المفتاح السري SHOP_ADMIN_KEY (سرّ في Supabase، ليس في الكود).
// الرموز تُخزَّن في جدول shop_cloud_secrets المقفل (RLS بلا سياسات: لا يصله إلا هذه الدالة).

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.4';

const sb = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

function safeEqual(a: string, b: string): boolean {
  const x = new TextEncoder().encode(a), y = new TextEncoder().encode(b);
  let d = x.length ^ y.length;
  for (let i = 0; i < Math.max(x.length, y.length); i++) d |= (x[i] ?? 0) ^ (y[i] ?? 0);
  return d === 0;
}

const refOf = (url: string): string | null => {
  const m = /^https:\/\/([a-z0-9-]+)\.supabase\.co\/?$/i.exec(String(url || '').trim());
  return m ? m[1].toLowerCase() : null;
};

async function inBatches<T, R>(items: T[], size: number, fn: (x: T) => Promise<R>): Promise<R[]> {
  const out: R[] = [];
  for (let i = 0; i < items.length; i += size) out.push(...(await Promise.all(items.slice(i, i + size).map(fn))));
  return out;
}

async function mgmt(ref: string, token: string, query: string): Promise<{ ok: boolean; status: number; data: any }> {
  // إعادة المحاولة عند أعطال بوابة Supabase المؤقتة (502/503/504) أو انقطاع الاتصال
  let last: { ok: boolean; status: number; data: any } = { ok: false, status: 0, data: 'no_response' };
  // نعيد المحاولة لاستعلامات القراءة فقط؛ تعديلات الهيكل لا تُكرَّر حتى لا تُنفَّذ مرتين
  const attempts = /^\s*select\b/i.test(query) ? 3 : 1;
  for (let i = 0; i < attempts; i++) {
    try {
      const res = await fetch(`https://api.supabase.com/v1/projects/${ref}/database/query`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ query }),
        signal: AbortSignal.timeout(50000),
      });
      const text = await res.text();
      let data: any = text;
      try { data = JSON.parse(text); } catch { /* نص */ }
      last = { ok: res.ok, status: res.status, data };
      if (![502, 503, 504, 544].includes(res.status) && !/connection timeout|terminated/i.test(String(text).slice(0, 400))) return last;
    } catch (e) {
      last = { ok: false, status: 0, data: 'network: ' + String(e).slice(0, 120) };
    }
    await new Promise((r) => setTimeout(r, 1500 * (i + 1)));
  }
  return last;
}

const errText = (r: { status: number; data: any }) => {
  const raw = typeof r.data === 'string' ? r.data : r.data?.message || JSON.stringify(r.data);
  if (/^\s*<!?(doctype|html)/i.test(String(raw))) return `(${r.status}) خدمة Supabase غير متاحة مؤقتاً، أعد المحاولة بعد دقائق`;
  return `(${r.status}) ${String(raw).slice(0, 300)}`;
};

async function currentVersion(ref: string, token: string): Promise<{ version: number; error?: string }> {
  const r = await mgmt(ref, token, 'select version from public.schema_info where id = 1');
  if (r.ok && Array.isArray(r.data) && r.data[0]) return { version: Number(r.data[0].version) || 0 };
  if (r.ok) return { version: 0 };                      // الجدول فارغ
  const msg = errText(r);
  if (/does not exist|schema_info/i.test(msg)) return { version: 0 }; // المشروع لم يُجهَّز بعد
  return { version: -1, error: msg };
}

async function loadMigrations(): Promise<{ version: number; name: string | null; sql: string }[]> {
  const { data } = await sb.from('shop_schema_migrations').select('version,name,sql').order('version', { ascending: true });
  return (data as any[]) || [];
}

async function shopInfo(uid: string) {
  const { data } = await sb.from('documents').select('data').eq('collection', 'users').eq('id', uid).maybeSingle();
  const d: any = data?.data;
  return { name: d?.storeName || d?.displayName || uid, cloud: d?.cloud || null };
}

async function applyOne(row: { uid: string; project_ref: string; access_token: string }, migs: { version: number; name: string | null; sql: string }[]) {
  const info = await shopInfo(row.uid);
  const cur = await currentVersion(row.project_ref, row.access_token);
  if (cur.version < 0) return { uid: row.uid, store: info.name, ok: false, error: cur.error, from: null, to: null, applied: [] as number[] };
  const pending = migrations_after(migs, cur.version);
  const applied: number[] = [];
  for (const m of pending) {
    const sql = `${m.sql}\n;\ninsert into public.schema_info (id, version) values (1, ${Number(m.version)}) on conflict (id) do update set version = excluded.version;`;
    const r = await mgmt(row.project_ref, row.access_token, sql);
    if (!r.ok) return { uid: row.uid, store: info.name, ok: false, error: `فشل التعديل رقم ${m.version}: ${errText(r)}`, from: cur.version, to: applied.length ? applied[applied.length - 1] : cur.version, applied };
    applied.push(m.version);
  }
  return { uid: row.uid, store: info.name, ok: true, from: cur.version, to: applied.length ? applied[applied.length - 1] : cur.version, applied };
}
const migrations_after = (migs: { version: number; name: string | null; sql: string }[], v: number) => migs.filter((m) => m.version > v);


// ---- إدارة حسابات الزبائن (للمدير فقط بمفتاح الإدارة): بديل عن الكتابة المباشرة من التطبيقات ----
const ADMIN_EMAIL = 'tlfghlbtghlby@gmail.com';
const PROTECTED_UIDS = new Set([`user_${ADMIN_EMAIL.toLowerCase()}`, 'admin_master_001']);
const RESERVED = new Set(['admin', 'admin_root', 'admin_master_001', ADMIN_EMAIL.toLowerCase(), ADMIN_EMAIL.toLowerCase().split('@')[0]]);
const FEATURE_KEYS = ['enableShifts','enableSalesReps','enableSupervisor','enableEmployee','enableCustomerPriceChecker','enableTelegram','enableModernDesign','enableWholesalePrice','enableSpecialPrice','enableAccounting','enableStaff','enableCheckerPlus','enableSessions'];
const EDITABLE_TEXT = ['displayName', 'storeName', 'phone'];

const b64 = (u: Uint8Array) => { let s = ''; for (const c of u) s += String.fromCharCode(c); return btoa(s); };
async function hashPassword(password: string): Promise<string> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: 210000 }, key, 256);
  return `pbkdf2$210000$${b64(salt)}$${b64(new Uint8Array(bits))}`;
}
const stripUser = (r: any) => { if (!r) return r; const { password, passwordHash, ...rest } = r; return { ...rest, hasPassword: Boolean(passwordHash || password) }; };
async function getDoc(collection: string, id: string) {
  const { data } = await sb.from('documents').select('data').eq('collection', collection).eq('id', id).maybeSingle();
  return (data as any)?.data ?? null;
}
async function putDoc(collection: string, id: string, data: unknown) {
  const { error } = await sb.from('documents').upsert({ collection, id, data, updated_at: new Date().toISOString() }, { onConflict: 'collection,id' });
  if (error) throw new Error('store_failed');
}
const cleanTimers = (t: any) => {
  const out: Record<string, any> = {};
  if (!t || typeof t !== 'object') return out;
  for (const k of FEATURE_KEYS) {
    const w = t[k]; if (!w || typeof w !== 'object') continue;
    const from = typeof w.from === 'string' && !isNaN(Date.parse(w.from)) ? w.from : undefined;
    const to = typeof w.to === 'string' && !isNaN(Date.parse(w.to)) ? w.to : undefined;
    if (from || to) out[k] = { ...(from ? { from } : {}), ...(to ? { to } : {}) };
  }
  return out;
};

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ error: 'method_not_allowed' }, 405);
  let body: any;
  try { body = await req.json(); } catch { return json({ error: 'bad_json' }, 400); }

  const adminKey = Deno.env.get('SHOP_ADMIN_KEY') || '';
  if (!adminKey || adminKey.length < 16) return json({ error: 'not_configured' }, 503);
  if (typeof body?.key !== 'string' || !safeEqual(body.key, adminKey)) {
    await new Promise((r) => setTimeout(r, 800)); // إبطاء التخمين
    return json({ error: 'unauthorized' }, 401);
  }

  const action = String(body?.action || '');
  try {
    if (action === 'save_token') {
      const uid = String(body?.uid || '').slice(0, 120);
      const token = String(body?.accessToken || '').trim();
      if (!uid || token.length < 20) return json({ error: 'bad_input' }, 400);
      const info = await shopInfo(uid);
      const ref = refOf(info.cloud?.url);
      if (!ref) return json({ error: 'no_cloud_url', message: 'احفظ رابط سحابة المحل أولاً ثم أعد المحاولة.' }, 400);
      const t = await mgmt(ref, token, 'select 1 as ok');
      if (!t.ok) {
        // 401/403 = الرمز مرفوض فعلاً؛ غير ذلك (انتهاء مهلة 544، 5xx، انقطاع) = قاعدة المحل لا تستجيب وليس الرمز هو الخلل
        if (t.status === 401 || t.status === 403) return json({ error: 'token_rejected', message: `الرمز مرفوض من Supabase. ${errText(t)}` }, 400);
        return json({ error: 'cloud_unreachable', message: `قاعدة بيانات هذا المحل لا تستجيب الآن (وليس الرمز هو المشكلة غالباً). أعد تشغيل المشروع (Restart project) من لوحة Supabase ثم أعد المحاولة. ${errText(t)}` }, 400);
      }
      const { error } = await sb.from('shop_cloud_secrets').upsert({ uid, project_ref: ref, access_token: token, updated_at: new Date().toISOString() });
      if (error) return json({ error: 'store_failed' }, 500);
      return json({ ok: true, ref });
    }

    if (action === 'get_token') {
      // يُرجع الرمز المحفوظ للمدير فقط (بعد التحقق من مفتاح الإدارة أعلاه) ليُعرض في خانة الرمز
      const uid = String(body?.uid || '').slice(0, 120);
      const { data } = await sb.from('shop_cloud_secrets').select('access_token,project_ref').eq('uid', uid).maybeSingle();
      return json({ ok: true, accessToken: data?.access_token || '', ref: data?.project_ref || '' });
    }

    if (action === 'save_creds' || action === 'get_creds') {
      // بيانات حسابات المحل (إيميل Supabase، إيميل Google Play، كلمة مرور Supabase): مقفلة بمفتاح الإدارة فقط
      const uid = String(body?.uid || '').slice(0, 120);
      if (!uid) return json({ error: 'bad_input' }, 400);
      if (action === 'get_creds') {
        const { data } = await sb.from('shop_admin_creds').select('supabase_email,play_email,supabase_password').eq('uid', uid).maybeSingle();
        return json({ ok: true, supabaseEmail: data?.supabase_email || '', playEmail: data?.play_email || '', supabasePassword: data?.supabase_password || '' });
      }
      const cut = (v: unknown) => String(v ?? '').slice(0, 300);
      const { error } = await sb.from('shop_admin_creds').upsert({
        uid, supabase_email: cut(body?.supabaseEmail), play_email: cut(body?.playEmail), supabase_password: cut(body?.supabasePassword), updated_at: new Date().toISOString(),
      });
      if (error) return json({ error: 'store_failed' }, 500);
      return json({ ok: true });
    }

    // ---- حسابات الزبائن ----
    if (action === 'clients_list') {
      const { data } = await sb.from('documents').select('id,data').eq('collection', 'users');
      const list = ((data as any[]) || []).map((r) => stripUser(r.data)).filter(Boolean);
      return json({ ok: true, clients: list });
    }

    if (action === 'client_create') {
      const username = String(body?.username || '').trim().toLowerCase();
      const password = String(body?.password || '');
      if (!username || /[\s\/]/.test(username) || username.length > 60) return json({ error: 'bad_username', message: 'اسم المستخدم غير صالح.' }, 400);
      if (RESERVED.has(username)) return json({ error: 'reserved', message: 'هذا الاسم محجوز للنظام.' }, 400);
      if (password.length < 6) return json({ error: 'weak_password', message: 'يجب ألا تقل كلمة المرور عن 6 خانات.' }, 400);
      const uid = 'user_' + username;
      if (await getDoc('users', uid)) return json({ error: 'exists', message: 'اسم المستخدم مستخدم مسبقاً.' }, 409);
      const now = new Date();
      const rec = {
        uid, username,
        displayName: String(body?.displayName || username).slice(0, 120),
        storeName: String(body?.storeName || '').slice(0, 120),
        phone: String(body?.phone || '').slice(0, 40),
        passwordHash: await hashPassword(password),
        role: 'client', isActive: true, isPermanent: false,
        trialExpiresAt: new Date(now.getTime() + 3 * 86400000).toISOString(),
        createdAt: now.toISOString(),
        requiresCloud: true,
      };
      await putDoc('users', uid, rec);
      return json({ ok: true, client: stripUser(rec) });
    }

    if (action === 'client_update') {
      const uid = String(body?.uid || '').slice(0, 120);
      if (!uid || PROTECTED_UIDS.has(uid)) return json({ error: 'protected' }, 400);
      const cur = await getDoc('users', uid);
      if (!cur) return json({ error: 'not_found', message: 'الحساب غير موجود.' }, 404);
      const f = (body?.fields && typeof body.fields === 'object') ? body.fields : {};
      const next: any = { ...cur, updatedAt: new Date().toISOString() };
      for (const k of EDITABLE_TEXT) if (typeof f[k] === 'string') next[k] = f[k].slice(0, 120);
      if (typeof f.isActive === 'boolean') next.isActive = f.isActive;
      if (typeof f.isPermanent === 'boolean') next.isPermanent = f.isPermanent;
      if ('trialExpiresAt' in f) next.trialExpiresAt = f.trialExpiresAt && !isNaN(Date.parse(f.trialExpiresAt)) ? f.trialExpiresAt : null;
      if (next.isPermanent) next.trialExpiresAt = null;
      for (const k of FEATURE_KEYS) if (typeof f[k] === 'boolean') next[k] = f[k];
      if ('featureTimers' in f) next.featureTimers = cleanTimers(f.featureTimers);
      if ('deviceLimits' in f) {
        // حدود الأجهزة لكل نوع: أعداد صحيحة 0..999 فقط، وغير الموجود = بلا حد
        const dl: Record<string, number> = {};
        const src = (f.deviceLimits && typeof f.deviceLimits === 'object') ? f.deviceLimits : {};
        for (const k of ['android', 'web', 'windows']) {
          const raw = (src as any)[k];
          if (raw === null || raw === undefined || raw === '') continue;
          const n = Math.floor(Number(raw));
          if (Number.isFinite(n) && n >= 0) dl[k] = Math.min(999, n);
        }
        next.deviceLimits = dl;
      }
      if (f.cloud === null) delete next.cloud;
      else if (f.cloud && typeof f.cloud === 'object') next.cloud = { url: String(f.cloud.url || '').slice(0, 200), anonKey: String(f.cloud.anonKey || '').slice(0, 800), enabled: f.cloud.enabled === true, ...(f.cloud.delta === true ? { delta: true } : {}) };
      const pw = typeof body?.newPassword === 'string' ? body.newPassword : '';
      if (pw) {
        if (pw.length < 6) return json({ error: 'weak_password', message: 'يجب ألا تقل كلمة المرور عن 6 خانات.' }, 400);
        next.passwordHash = await hashPassword(pw); delete next.password;
      }
      await putDoc('users', uid, next);
      // نسخ علامات الميزات ومددها إلى وثيقة المتجر ليراها التطبيق
      const store = await getDoc('stores', `store_${uid}`);
      if (store) {
        const patch: Record<string, unknown> = {};
        for (const k of FEATURE_KEYS) if (typeof next[k] === 'boolean') patch[k] = next[k];
        patch.featureTimers = next.featureTimers || {};
        await putDoc('stores', `store_${uid}`, { ...store, ...patch, settings: { ...(store.settings || {}), ...patch } });
      }
      return json({ ok: true, client: stripUser(next) });
    }

    if (action === 'client_extend') {
      const uid = String(body?.uid || '').slice(0, 120);
      const days = Math.floor(Number(body?.days));
      if (!uid || PROTECTED_UIDS.has(uid) || !(days > 0 && days <= 3650)) return json({ error: 'bad_input' }, 400);
      const cur = await getDoc('users', uid);
      if (!cur) return json({ error: 'not_found' }, 404);
      const base = cur.trialExpiresAt ? Date.parse(cur.trialExpiresAt) : Date.now();
      const start = Math.max(isNaN(base) ? Date.now() : base, Date.now());
      const next = { ...cur, isPermanent: false, trialExpiresAt: new Date(start + days * 86400000).toISOString(), updatedAt: new Date().toISOString() };
      await putDoc('users', uid, next);
      return json({ ok: true, client: stripUser(next) });
    }

    if (action === 'client_delete') {
      const uid = String(body?.uid || '').slice(0, 120);
      if (!uid || PROTECTED_UIDS.has(uid)) return json({ error: 'protected', message: 'لا يمكن حذف حساب المدير العام.' }, 400);
      await sb.from('documents').delete().eq('collection', 'users').eq('id', uid);
      await sb.from('documents').delete().eq('collection', 'stores').eq('id', `store_${uid}`);
      await sb.from('shop_cloud_secrets').delete().eq('uid', uid);
      await sb.from('shop_admin_creds').delete().eq('uid', uid);
      return json({ ok: true });
    }

    if (action === 'delete_token') {
      const uid = String(body?.uid || '').slice(0, 120);
      await sb.from('shop_cloud_secrets').delete().eq('uid', uid);
      return json({ ok: true });
    }

    if (action === 'status' || action === 'apply') {
      const only = body?.uid ? String(body.uid).slice(0, 120) : null;
      let q = sb.from('shop_cloud_secrets').select('uid,project_ref,access_token').order('uid', { ascending: true });
      if (only) q = q.eq('uid', only);
      const { data: allRows } = await q;
      // دفعات: يرسل التطبيق offset/limit فنعالج جزءاً فقط ونعيد next للدفعة التالية (بلا offset/limit نعالج الكل كما قبل)
      const total = ((allRows as any[]) || []).length;
      const hasPage = body?.limit !== undefined;
      const offset = Math.max(0, Math.floor(Number(body?.offset)) || 0);
      const limit = Math.max(1, Math.min(50, Math.floor(Number(body?.limit)) || 20));
      const rows = hasPage ? ((allRows as any[]) || []).slice(offset, offset + limit) : allRows;
      const next = hasPage && offset + limit < total ? offset + limit : null;
      const migs = await loadMigrations();
      const latest = migs.length ? migs[migs.length - 1].version : 0;
      const list = (rows as any[]) || [];
      if (!list.length) return json({ ok: true, latest, total, next: null, shops: [], results: [], changed: 0, failed: 0, message: 'لا يوجد محل له رمز وصول محفوظ.' });

      if (action === 'status') {
        // نفحص المحلات بالتوازي (5 معاً) بدل واحداً بعد واحد
        const shops = await inBatches(list, 5, async (row: any) => {
          const info = await shopInfo(row.uid);
          const cur = await currentVersion(row.project_ref, row.access_token);
          return { uid: row.uid, store: info.name, version: cur.version < 0 ? null : cur.version, pending: cur.version < 0 ? null : migrations_after(migs, cur.version).length, error: cur.error };
        });
        return json({ ok: true, latest, total, next, shops });
      }

      const results = await inBatches(list, 5, (row: any) => applyOne(row, migs));
      const changed = results.filter((r) => r.applied.length > 0).length;
      const failed = results.filter((r) => !r.ok).length;
      return json({
        ok: true, latest, total, next, results, changed, failed,
        message: failed ? `فشل ${failed} محل، راجع التفاصيل.` : changed ? `رُفعت التعديلات على ${changed} محل.` : 'ليس هناك تعديلات نحتاج إلى رفعها.',
      });
    }
    // ---- إصدارات التطبيق (يظهر للزبائن زر التحديث إذا كان إصدارهم أقل) ----
    if (action === 'alerts_list') {
      // تحذيرات سحابات المحلات التي لم تردّ على الفحص اليومي (تُغلق تلقائياً عند أول رد ناجح)
      const { data } = await sb.from('shop_cloud_alerts').select('uid,store,first_failed_at,last_failed_at,fail_count,last_error').is('resolved_at', null).order('first_failed_at', { ascending: true });
      return json({ ok: true, alerts: data || [] });
    }
    if (action === 'get_release') {
      const { data } = await sb.from('system_settings').select('latest_version,update_url_android,update_url_windows,update_message,min_required_version,changelog').eq('id', 'global_config').maybeSingle();
      return json({ ok: true, release: data || null });
    }
    if (action === 'set_release') {
      const ver = String(body?.version || '').trim();
      if (!/^\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(ver)) return json({ error: 'bad_version', message: 'الإصدار بصيغة 2.3.0' }, 400);
      const okUrl = (u: unknown) => { const t = String(u || '').trim(); return !t ? null : /^https:\/\/[^\s]{4,500}$/i.test(t) ? t : undefined; };
      const ua = okUrl(body?.urlAndroid), uw = okUrl(body?.urlWindows);
      if (ua === undefined || uw === undefined) return json({ error: 'bad_url', message: 'الرابط يجب أن يبدأ بـ https://' }, 400);
      const notes: string[] = Array.isArray(body?.notes) ? body.notes.map((x: unknown) => String(x).trim().slice(0, 200)).filter(Boolean).slice(0, 12) : [];
      const { data: cur } = await sb.from('system_settings').select('changelog').eq('id', 'global_config').maybeSingle();
      let cl: any[] = Array.isArray((cur as any)?.changelog) ? (cur as any).changelog.filter((e: any) => e && e.version) : [];
      const today = new Date().toISOString().slice(0, 10);
      cl = cl.filter((e) => e.version !== ver).map((e) => (e.title === 'الإصدار الحالي' ? { ...e, title: 'الإصدار السابق' } : e));
      cl.unshift({ date: today, version: ver, title: 'الإصدار الحالي', notes });
      const patch: Record<string, unknown> = { latest_version: ver, update_url_android: ua, update_url_windows: uw, changelog: cl.slice(0, 30), latest_released_at: new Date().toISOString() };
      const { error } = await sb.from('system_settings').update(patch).eq('id', 'global_config');
      if (error) return json({ error: 'save_failed', message: String(error.message).slice(0, 200) }, 500);
      return json({ ok: true, version: ver });
    }
    return json({ error: 'unknown_action' }, 400);
  } catch (e) {
    console.error('shop_cloud_admin_failed', String(e).slice(0, 300));
    return json({ error: 'server_error' }, 500);
  }
});
