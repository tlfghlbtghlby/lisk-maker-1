// دالة Supabase Edge لربط المتاجر والزبائن ببوت التليجرام.
// التوكن لا يُكتب في الكود أبداً: يُخزَّن كسرّ في Supabase (TELEGRAM_BOT_TOKEN).
//
// الإجراءات (POST JSON {action, ...}):
//   info      : اسم البوت
//   register  : تسجيل رمز ربط (متجر أو زبون أو مندوب)
//   status    : عدد المحادثات المرتبطة
//   notify    : إرسال رسالة للمتجر و/أو للزبون
//   unlink    : فك الربط
//   summary_sync / summary_run : ملخص نهاية اليوم (المتجر يرفع آخر نسخة، وpg_cron يرسلها في الوقت المحدد)
//   document  : إرسال ملف (نسخة احتياطية مضغوطة base64) إلى محادثات المتجر
// وبالإضافة لذلك تستقبل ويب هوك التليجرام (رسائل المستخدمين للبوت).

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.4';

const sb = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
  auth: { persistSession: false },
});

// التوكن وسرّ الـ webhook: من أسرار Supabase إن وُجدت، وإلا من جدول tg_config (service role فقط)
let TOKEN = Deno.env.get('TELEGRAM_BOT_TOKEN') ?? '';
let WEBHOOK_SECRET = Deno.env.get('TELEGRAM_WEBHOOK_SECRET') ?? '';
let configLoadedAt = 0;
async function loadConfig() {
  if (TOKEN && WEBHOOK_SECRET) return;
  if (Date.now() - configLoadedAt < 60_000 && TOKEN) return;
  configLoadedAt = Date.now();
  const { data } = await sb.from('tg_config').select('key, value');
  for (const row of data || []) {
    if (row.key === 'bot_token' && !Deno.env.get('TELEGRAM_BOT_TOKEN')) TOKEN = row.value;
    if (row.key === 'webhook_secret' && !Deno.env.get('TELEGRAM_WEBHOOK_SECRET')) WEBHOOK_SECRET = row.value;
  }
}

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

async function sha256(text: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(buf)).map(b => b.toString(16).padStart(2, '0')).join('');
}

// إثبات هوية صاحب الحساب (أول ربط فقط): نفس أسلوب account-status.
const isHash = (v: unknown): v is string => typeof v === 'string' && v.startsWith('pbkdf2$') && v.split('$').length === 4;
const sameHash = (a: string, b: string) => { if (a.length !== b.length) return false; let d = 0; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i); return d === 0; };
async function ownsStore(storeUid: string, passwordHash: string): Promise<boolean> {
  if (!isHash(passwordHash)) return false;
  const { data } = await sb.from('documents').select('data').eq('collection', 'users').eq('id', storeUid).maybeSingle();
  const rec: any = (data as any)?.data;
  return !!rec && isHash(rec.passwordHash) && sameHash(rec.passwordHash, passwordHash);
}

// حساب انتهى اشتراكه (يُستثنى المدير والدائم). النسخ الاحتياطي اليومي لا يتأثر.
const TG_ADMIN = 'user_tlfghlbtghlby@gmail.com';
async function storeExpired(storeUid: string): Promise<boolean> {
  if (storeUid === TG_ADMIN) return false;
  const { data } = await sb.from('documents').select('data').eq('collection', 'users').eq('id', storeUid).maybeSingle();
  const r: any = (data as any)?.data;
  return !!r && !r.isPermanent && !!r.trialExpiresAt && new Date(r.trialExpiresAt).getTime() < Date.now();
}
// حساب أوقفه المدير: لا يخدمه البوت إطلاقاً (حتى النسخ الاحتياطي)، ويعود تلقائياً عند إعادة التفعيل (البند 98/99)
async function storeDisabled(storeUid: string): Promise<boolean> {
  if (storeUid === TG_ADMIN) return false;
  const { data } = await sb.from('documents').select('data').eq('collection', 'users').eq('id', storeUid).maybeSingle();
  return (data as any)?.data?.isActive === false;
}
const EXPIRED_MSG = 'انتهى اشتراكك في هذه الميزة. النسخ الاحتياطي اليومي يستمر، وجدّد الاشتراك لتعود بقية الإشعارات.';

async function tg(method: string, payload: Record<string, unknown>) {
  const res = await fetch(`https://api.telegram.org/bot${TOKEN}/${method}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  return res.json().catch(() => ({ ok: false }));
}

// تقسيم الرسائل الطويلة (حد التليجرام 4096 حرفاً)
function chunk(text: string, size = 3800): string[] {
  if (text.length <= size) return [text];
  const out: string[] = [];
  let cur = '';
  for (const line of text.split('\n')) {
    if ((cur + '\n' + line).length > size) {
      if (cur) out.push(cur);
      cur = line.slice(0, size);
    } else {
      cur = cur ? cur + '\n' + line : line;
    }
  }
  if (cur) out.push(cur);
  return out;
}

async function sendTo(chatId: number, text: string): Promise<boolean> {
  let ok = true;
  for (const part of chunk(text)) {
    const r = await tg('sendMessage', {
      chat_id: chatId,
      text: part,
      parse_mode: 'HTML',
      disable_web_page_preview: true,
    });
    if (!r.ok) {
      ok = false;
      // المستخدم حظر البوت أو حذف المحادثة: نفك الربط تلقائياً
      // 403 فقط (حُظر البوت أو أُخرج من المحادثة). خطأ 400 قد يأتي من نص رسالة غير صالح فلا يُفك به ربط أي محل
      if (r.error_code === 403) {
        await sb.from('tg_chats').delete().eq('chat_id', chatId);
      }
      break;
    }
  }
  return ok;
}

async function authStore(storeUid: string, secret: string): Promise<boolean> {
  if (!storeUid || !secret) return false;
  const { data } = await sb.from('tg_stores').select('secret_hash').eq('store_uid', storeUid).maybeSingle();
  if (!data) return false;
  return sameHash(String(data.secret_hash), await sha256(secret));
}

const kindOf = (k: unknown): 'store' | 'customer' | 'rep' | 'images' => (k === 'customer' ? 'customer' : k === 'rep' ? 'rep' : k === 'images' ? 'images' : 'store');
// معرّف الكيان المرتبط: الزبون أو المندوب (يُخزَّن في العمود customer_id)
const entityOf = (kind: string, body: any): string =>
  kind === 'customer' ? String(body.customerId || '') : kind === 'rep' ? String(body.repId || '') : '';

const CODE_RE = /^(ST|CU|RP|IM)-[A-Z0-9]{8}$/;
// في المجموعات يرسل المالك الرمز مباشرة أو بصيغة /link الرمز (تعمل حتى مع وضع الخصوصية)
const LINK_RE = /^(?:\/(?:LINK|START)(?:@\w+)?\s+)?((?:ST|CU|RP|IM)-[A-Z0-9]{8})$/;

async function handleUpdate(update: any) {
  const msg = update?.message;
  if (!msg || !msg.chat) return;
  const chatId: number = msg.chat.id;
  const name: string = [msg.from?.first_name, msg.from?.last_name].filter(Boolean).join(' ') || msg.chat.title || '';
  let text: string = String(msg.text || '').trim().toUpperCase();
  const lm = LINK_RE.exec(text); if (lm) text = lm[1];

  if (text === '/START' || text === '/HELP') {
    await sendTo(
      chatId,
      '👋 أهلاً بك!\n\nأرسل الرمز للربط\n\nلإيقاف الإشعارات أرسل /stop'
    );
    return;
  }
  if (text === '/STOP') {
    await sb.from('tg_chats').delete().eq('chat_id', chatId);
    await sendTo(chatId, '✅ تم إيقاف الإشعارات وفك كل الارتباطات لهذه المحادثة.');
    return;
  }
  if (!CODE_RE.test(text)) {
    if (msg.chat.type !== 'private') return; // في المجموعات لا نردّ على كل رسالة
    await sendTo(chatId, '⚠️ لم أفهم الرسالة. أرسل رمز الربط فقط (مثال: <code>ST-AB12CD34</code>).');
    return;
  }

  const { data: code } = await sb.from('tg_codes').select('*').eq('code', text).maybeSingle();
  if (!code) {
    await sendTo(chatId, '❌ الرمز غير صحيح أو غير مسجّل. تأكد من نسخه من البرنامج.');
    return;
  }
  const { data: store } = await sb.from('tg_stores').select('store_name').eq('store_uid', code.store_uid).maybeSingle();
  const storeName = store?.store_name || 'المتجر';

  const { error } = await sb.from('tg_chats').upsert(
    {
      kind: code.kind,
      store_uid: code.store_uid,
      customer_id: code.customer_id || '',
      chat_id: chatId,
      chat_name: name,
    },
    { onConflict: 'kind,store_uid,customer_id,chat_id' }
  );
  if (error) {
    await sendTo(chatId, '⚠️ حدث خطأ أثناء الربط، حاول مرة أخرى.');
    return;
  }

  if (code.kind === 'images') {
    await sendTo(chatId, `✅ <b>تم ربط مجموعة صور المواد للمتجر «${esc(storeName)}» بنجاح</b>\nستُرفع هنا صور المواد من البرنامج (لا تحذف الرسائل، فالصور تُعرض للزبائن من هنا).`);
  } else if (code.kind === 'store') {
    await sendTo(chatId, `✅ <b>تم ربط متجرك «${esc(storeName)}» بنجاح</b>\nستصلك هنا كل الأحداث التي تحددها من إعدادات البرنامج.`);
  } else if (code.kind === 'rep') {
    await sendTo(
      chatId,
      `✅ <b>تم ربط حسابك كمندوب مع المتجر «${esc(storeName)}» بنجاح</b>\nستصلك هنا كشوفات أرباحك والقوائم المباعة باسمك وتصفية أرباحك.`
    );
  } else {
    await sendTo(
      chatId,
      `✅ <b>تم ربط حساباتك المالية مع المتجر «${esc(storeName)}» بنجاح</b>\nستصلك هنا قوائمك ودينك والمسدّد والمتبقي لحظة بلحظة.`
    );
  }
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ error: 'method_not_allowed' }, 405);
  await loadConfig();
  if (!TOKEN) return json({ error: 'bot_token_not_configured' }, 500);

  // ويب هوك التليجرام
  const hookHeader = req.headers.get('x-telegram-bot-api-secret-token');
  if (hookHeader !== null) {
    if (!WEBHOOK_SECRET || !sameHash(hookHeader, WEBHOOK_SECRET)) return json({ error: 'forbidden' }, 403);
    try {
      await handleUpdate(await req.json());
    } catch (e) {
      console.error('webhook error', e);
    }
    return json({ ok: true });
  }

  let body: any;
  try {
    body = await req.json();
  } catch {
    return json({ error: 'bad_json' }, 400);
  }
  const action = String(body?.action || '');

  if (action === 'info') {
    const me = await tg('getMe', {});
    return json({ ok: Boolean(me.ok), username: me.result?.username || null });
  }

  // ملخص نهاية اليوم: يستدعيه pg_cron كل 10 دقائق (مفتاح cron_key من tg_config) ويرسل لكل متجر حان وقته
  if (action === 'summary_run') {
    const { data: ck } = await sb.from('tg_config').select('value').eq('key', 'cron_key').maybeSingle();
    const given = req.headers.get('x-cron-key') || '';
    if (!ck?.value || !sameHash(String(ck.value), given)) return json({ error: 'forbidden' }, 403);
    const { data: rows } = await sb.from('tg_summary').select('*').eq('enabled', true).not('body', 'is', null).limit(500);
    let sentStores = 0;
    for (const r of rows || []) {
      if ((await storeExpired(String(r.store_uid))) || (await storeDisabled(String(r.store_uid)))) continue;
      const loc = new Date(Date.now() + (Number(r.tz) || 0) * 60000);
      const localDay = loc.toISOString().slice(0, 10);
      if (r.sent_day === localDay || r.day !== localDay || loc.getUTCHours() < Number(r.hour)) continue;
      const { data: chats } = await sb.from('tg_chats').select('chat_id').eq('store_uid', r.store_uid).eq('kind', 'store');
      let sent = 0;
      for (const c of chats || []) if (await sendTo(Number(c.chat_id), String(r.body))) sent++;
      if (sent > 0) { await sb.from('tg_summary').update({ sent_day: localDay }).eq('store_uid', r.store_uid); sentStores++; }
    }
    return json({ ok: true, sentStores });
  }

  const storeUid = String(body?.storeUid || '');
  const secret = String(body?.secret || '');

  if (action === 'register') {
    const kind = kindOf(body.kind);
    if (await storeDisabled(storeUid)) return json({ error: 'disabled' }, 403);
    if (await storeExpired(storeUid)) return json({ error: 'expired', message: EXPIRED_MSG }, 403);
    const code = String(body.code || '').toUpperCase();
    if (!CODE_RE.test(code) || !storeUid || secret.length < 16) return json({ error: 'bad_request' }, 400);

    const { data: existing } = await sb.from('tg_stores').select('secret_hash').eq('store_uid', storeUid).maybeSingle();
    const hash = await sha256(secret);
    if (!existing) {
      // أول ربط لهذا المتجر (أي نوع): لا بد من إثبات أنك صاحب الحساب (storeUid وحده معروف عاماً عبر رابط فاحص الأسعار)
      if (!(await ownsStore(storeUid, String(body.passwordHash || '')))) return json({ error: 'forbidden' }, 403);
      const { error } = await sb.from('tg_stores').insert({ store_uid: storeUid, secret_hash: hash, store_name: body.storeName || null });
      if (error) return json({ error: 'store_insert_failed' }, 500);
    } else if (!sameHash(String(existing.secret_hash), hash)) {
      // السرّ المحلي لا يطابق المسجّل (مثلاً أُنشئ سرّ جديد بعد فقدان الإعدادات): لا يُبدَّل إلا لمن يثبت أنه صاحب المتجر
      // ببصمة كلمة المرور، وهو نفس الإثبات المطلوب عند أول ربط. غير ذلك يبقى الرفض.
      if (!(await ownsStore(storeUid, String(body.passwordHash || '')))) return json({ error: 'forbidden' }, 403);
      const upd: Record<string, unknown> = { secret_hash: hash };
      if (body.storeName) upd.store_name = body.storeName;
      const { error: updErr } = await sb.from('tg_stores').update(upd).eq('store_uid', storeUid);
      if (updErr) return json({ error: 'store_update_failed' }, 500);
    } else {
      // السرّ مطابق: كان يكفي معرفته لربط محادثة جديدة. الآن نفحص ملكية الحساب أيضاً.
      // خطوة 1 (الافتراضي): نسجّل فقط الحالات غير المثبتة في السجل بلا رفض، حتى لا نقطع أحداً.
      // خطوة 2: بعد تحديث التطبيقات نضبط السرّ TG_REGISTER_REQUIRE_OWNER=1 فيُرفض غير المثبَت.
      if (!(await ownsStore(storeUid, String(body.passwordHash || '')))) {
        if (Deno.env.get('TG_REGISTER_REQUIRE_OWNER') === '1') return json({ error: 'forbidden' }, 403);
        console.warn('tg_register_unproven', storeUid.slice(0, 6));
      }
      if (body.storeName) await sb.from('tg_stores').update({ store_name: body.storeName }).eq('store_uid', storeUid);
    }

    const entityId = entityOf(kind, body);
    const { data: taken } = await sb.from('tg_codes').select('store_uid, customer_id').eq('code', code).maybeSingle();
    if (taken && (taken.store_uid !== storeUid || (taken.customer_id || '') !== entityId)) {
      return json({ error: 'code_taken' }, 409);
    }
    const { error } = await sb.from('tg_codes').upsert({
      code,
      kind,
      store_uid: storeUid,
      customer_id: kind === 'store' ? null : entityId,
      customer_name: kind === 'customer' ? body.customerName || null : kind === 'rep' ? body.repName || null : null,
    });
    if (error) return json({ error: 'code_insert_failed' }, 500);
    return json({ ok: true });
  }

  if (!(await authStore(storeUid, secret))) return json({ error: 'forbidden' }, 403);
  if (action !== 'unlink' && action !== 'status' && (await storeDisabled(storeUid))) return json({ error: 'disabled' }, 403);
  // كل شيء عدا النسخ الاحتياطي (document) والحالة وفك الربط يتوقف عند انتهاء الاشتراك
  if (action !== 'document' && action !== 'status' && action !== 'unlink' && (await storeExpired(storeUid))) return json({ error: 'expired', message: EXPIRED_MSG }, 403);

  if (action === 'summary_sync') {
    const day = String(body.day || '').slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return json({ error: 'bad_request' }, 400);
    const { error } = await sb.from('tg_summary').upsert({
      store_uid: storeUid,
      enabled: body.enabled === true,
      hour: Math.min(23, Math.max(0, Number(body.hour) || 0)),
      tz: Math.min(840, Math.max(-720, Number(body.tz) || 0)),
      day,
      body: String(body.text || '').slice(0, 3800),
      updated_at: new Date().toISOString(),
    }, { onConflict: 'store_uid' });
    if (error) return json({ error: 'sync_failed' }, 500);
    return json({ ok: true });
  }

  if (action === 'status') {
    const kind = kindOf(body.kind);
    const { data } = await sb
      .from('tg_chats')
      .select('chat_name, linked_at')
      .eq('store_uid', storeUid)
      .eq('kind', kind)
      .eq('customer_id', entityOf(kind, body));
    return json({ ok: true, linked: (data || []).length, chats: data || [] });
  }

  if (action === 'unlink') {
    const kind = kindOf(body.kind);
    await sb
      .from('tg_chats')
      .delete()
      .eq('store_uid', storeUid)
      .eq('kind', kind)
      .eq('customer_id', entityOf(kind, body));
    // نحرّر الرمز أيضاً: فك الربط يعني ألا يعمل الرمز القديم بعد الآن (وألا يبقى محجوزاً)
    let codeQuery = sb.from('tg_codes').delete().eq('store_uid', storeUid).eq('kind', kind);
    codeQuery = kind === 'store' ? codeQuery.is('customer_id', null) : codeQuery.eq('customer_id', entityOf(kind, body));
    await codeQuery;
    return json({ ok: true });
  }

  if (action === 'notify') {
    let sent = 0;
    const text = String(body.text || '');
    if (text) {
      const { data: chats } = await sb.from('tg_chats').select('chat_id').eq('store_uid', storeUid).eq('kind', 'store');
      for (const c of chats || []) if (await sendTo(Number(c.chat_id), text)) sent++;
    }
    const customerText = String(body.customerText || '');
    if (customerText && body.customerId) {
      const { data: chats } = await sb
        .from('tg_chats')
        .select('chat_id')
        .eq('store_uid', storeUid)
        .eq('kind', 'customer')
        .eq('customer_id', String(body.customerId));
      for (const c of chats || []) if (await sendTo(Number(c.chat_id), customerText)) sent++;
    }
    const repText = String(body.repText || '');
    if (repText && body.repId) {
      const { data: chats } = await sb
        .from('tg_chats')
        .select('chat_id')
        .eq('store_uid', storeUid)
        .eq('kind', 'rep')
        .eq('customer_id', String(body.repId));
      for (const c of chats || []) if (await sendTo(Number(c.chat_id), repText)) sent++;
    }
    return json({ ok: true, sent });
  }

  if (action === 'img_upload') {
    const items: any[] = Array.isArray(body.items) ? body.items.slice(0, 3) : [];
    if (!items.length) return json({ error: 'bad_request' }, 400);
    const { data: chats } = await sb.from('tg_chats').select('chat_id').eq('store_uid', storeUid).eq('kind', 'images').limit(1);
    const chat = chats?.[0];
    if (!chat) return json({ error: 'no_images_chat' }, 409);
    const out: { pid: string; file_id?: string; error?: string; retryAfter?: number }[] = [];
    for (const it of items) {
      const pid = String(it?.pid || '').slice(0, 80);
      const b64 = String(it?.b64 || '');
      if (!pid || !b64 || b64.length > 600_000) { out.push({ pid, error: 'bad_item' }); continue; }
      let bin: Uint8Array;
    try { bin = Uint8Array.from(atob(b64), c => c.charCodeAt(0)); } catch { return json({ error: 'bad_base64' }, 400); }
      const fd = new FormData();
      fd.append('chat_id', String(chat.chat_id));
      fd.append('disable_notification', 'true');
      fd.append('caption', String(it?.name || '').slice(0, 200));
      fd.append('photo', new Blob([bin], { type: 'image/jpeg' }), 'p.jpg');
      const res = await fetch(`https://api.telegram.org/bot${TOKEN}/sendPhoto`, { method: 'POST', body: fd });
      const r = await res.json().catch(() => ({ ok: false }));
      if (r.ok) {
        const sizes: any[] = r.result?.photo || [];
        out.push({ pid, file_id: sizes[sizes.length - 1]?.file_id });
      } else if (r.error_code === 429) {
        out.push({ pid, error: 'rate', retryAfter: Number(r.parameters?.retry_after) || 10 });
        break;
      } else {
        if (r.error_code === 403 || r.error_code === 400) await sb.from('tg_chats').delete().eq('store_uid', storeUid).eq('kind', 'images');
        out.push({ pid, error: String(r.description || 'failed').slice(0, 120) });
        break;
      }
    }
    return json({ ok: true, results: out });
  }

  if (action === 'document') {
    const b64 = String(body.dataB64 || '');
    if (!b64) return json({ error: 'bad_request' }, 400);
    if (b64.length > 28_000_000) return json({ error: 'too_large' }, 413);
    const filename = String(body.filename || 'backup.json.gz').replace(/[\\/:*?"<>|\r\n]/g, '_').slice(0, 120);
    const caption = String(body.caption || '').slice(0, 1000);
    const bin = Uint8Array.from(atob(b64), c => c.charCodeAt(0));
    const { data: chats } = await sb.from('tg_chats').select('chat_id').eq('store_uid', storeUid).eq('kind', 'store');
    let sent = 0;
    for (const c of chats || []) {
      const fd = new FormData();
      fd.append('chat_id', String(c.chat_id));
      if (caption) fd.append('caption', caption);
      fd.append('document', new Blob([bin], { type: 'application/gzip' }), filename);
      const res = await fetch(`https://api.telegram.org/bot${TOKEN}/sendDocument`, { method: 'POST', body: fd });
      const r = await res.json().catch(() => ({ ok: false }));
      if (r.ok) sent++;
      else if (r.error_code === 403) await sb.from('tg_chats').delete().eq('chat_id', c.chat_id);
    }
    return json({ ok: true, sent, linked: (chats || []).length });
  }

  return json({ error: 'unknown_action' }, 400);
});
