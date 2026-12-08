import React, { useState, useEffect } from 'react';
import ShopCloudAdmin from './ShopCloudAdmin';
import ShopCredsAdmin from './ShopCredsAdmin';
import { TIMER_FEATURES, cleanTimers, type FeatureTimers } from '../utils/featureTimers';
import ShopCloudPush from './ShopCloudPush';
import ShopCloudAlerts from './ShopCloudAlerts';
import AppReleaseBox from './AppReleaseBox';
import { shopAdminCall, getAdminKey } from '../utils/shopCloudPush';
import { setShopCloudCfg, makeShopClient, probeShopCloud } from '../utils/shopCloud';
import { 
  createClientAccount, 
  loadAllClientAccounts, 
  toggleClientAccountStatus,
  updateClientAccount,
  deleteClientAccount,
  updateClientSubscription,
  secureAllPasswords,
  CreateClientInput,
  UpdateClientInput,
  getDocument,
  setDocument,
  supabase
} from '../supabase';
import { DEVICE_PLATFORMS, PLATFORM_LABELS, platformOf, isSessionOnline, formatLastSeen, supportsDelta, versionLabel, type DevicePlatform } from '../utils/deviceSession';
import { UserProfile, ADMIN_EMAIL } from '../types';
import { 
  ShieldCheck, 
  UserPlus, 
  Users, 
  Store, 
  Phone, 
  Lock, 
  User, 
  CheckCircle, 
  AlertCircle, 
  Search, 
  RefreshCw,
  Power,
  Pencil,
  Trash2,
  X,
  Save,
  Check,
  KeyRound,
  Copy,
  Eye,
  EyeOff,
  Calendar,
  Clock,
  Sparkles,
  Crown,
  Zap
} from 'lucide-react';

import { AiScanLimitsCard } from './AiScanLimitsCard';

export const AdminPanel: React.FC = () => {
  const [clients, setClients] = useState<UserProfile[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isMigrating, setIsMigrating] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');

  // Form fields for new client
  const [username, setUsername] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [storeName, setStoreName] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [initialPlan, setInitialPlan] = useState<'trial3' | 'permanent' | 'monthly' | 'yearly'>('trial3');
  // سحابة المحل المستقلة (اختيارية عند إنشاء الحساب)
  const [newCloudUrl, setNewCloudUrl] = useState('');
  const [newCloudKey, setNewCloudKey] = useState('');
  const [newCloudToken, setNewCloudToken] = useState('');

  // Edit modal state
  const [editingClient, setEditingClient] = useState<UserProfile | null>(null);
  const [editDisplayName, setEditDisplayName] = useState('');
  const [editStoreName, setEditStoreName] = useState('');
  const [editPhone, setEditPhone] = useState('');
  const [editPassword, setEditPassword] = useState('');
  const [editIsActive, setEditIsActive] = useState(true);
  const [editIsPermanent, setEditIsPermanent] = useState(false);
  const [editExpiresAt, setEditExpiresAt] = useState('');
  const [editEnableShifts, setEditEnableShifts] = useState(true);
  const [editEnableSalesReps, setEditEnableSalesReps] = useState(false);
  const [editEnableSupervisor, setEditEnableSupervisor] = useState(true);
  const [editEnableEmployee, setEditEnableEmployee] = useState(true);
  const [editEnableCustomerPriceChecker, setEditEnableCustomerPriceChecker] = useState(true);
  const [editEnableTelegram, setEditEnableTelegram] = useState(true);
  const [editEnableModernDesign, setEditEnableModernDesign] = useState(true);
  const [editEnableWholesalePrice, setEditEnableWholesalePrice] = useState(true);
  const [editEnableSpecialPrice, setEditEnableSpecialPrice] = useState(true);
  const [editEnableAccounting, setEditEnableAccounting] = useState(true);
  const [editEnableStaff, setEditEnableStaff] = useState(true);
  const [editEnableCheckerPlus, setEditEnableCheckerPlus] = useState(false);
  const [editEnableSessions, setEditEnableSessions] = useState(true);
  const [editTimers, setEditTimers] = useState<FeatureTimers>({});
  const [timerKey, setTimerKey] = useState<string | null>(null);
  const [tmFrom, setTmFrom] = useState('');
  const [tmTo, setTmTo] = useState('');
  const [editAiEnabled, setEditAiEnabled] = useState(true);
  const [editAiDaily, setEditAiDaily] = useState('');
  // الأجهزة المسجلة لكل حساب (من وثائق الجلسات) وحدود الأجهزة لكل نوع: فارغ = بلا حد، 0 = ممنوع
  const [sessionsByUid, setSessionsByUid] = useState<Record<string, any[]>>({});
  const [editDeviceLimits, setEditDeviceLimits] = useState<Record<DevicePlatform, string>>({ android: '', web: '', windows: '' });
  const [isSavingEdit, setIsSavingEdit] = useState(false);
  const [actionLoadingUid, setActionLoadingUid] = useState<string | null>(null);

  // Delete modal state
  const [clientToDelete, setClientToDelete] = useState<UserProfile | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  // Password visibility map

  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  const fetchClients = async () => {
    setIsLoading(true);
    try {
      const list = await loadAllClientAccounts();
      setClients(list as UserProfile[]);
      // تعريف وجهة كل محل على جهاز المدير (تعديلات المدير على وثيقة المحل تذهب لسحابته)
      (list as any[]).forEach((c) => { if (c?.uid && c.cloud) setShopCloudCfg(c.uid, c.cloud); });
    } catch (e: any) {
      console.error("Error loading clients:", e);
    } finally {
      setIsLoading(false);
    }
  };

  // كل الجلسات المسجلة (جهاز = وثيقة)، مجمّعة حسب الحساب؛ بصفحات كي لا يقصّ حد الصفوف الأعداد
  const fetchSessions = async () => {
    try {
      const map: Record<string, any[]> = {};
      const PAGE = 1000;
      for (let from = 0; from < 20000; from += PAGE) {
        const { data, error } = await supabase.from('documents').select('data').eq('collection', 'sessions').order('id').range(from, from + PAGE - 1);
        if (error) throw error;
        for (const r of data || []) {
          const d: any = (r as any).data;
          if (d?.userId) (map[d.userId] ||= []).push(d);
        }
        if (!data || data.length < PAGE) break;
      }
      setSessionsByUid(map);
    } catch (e) {
      console.warn('Could not load device sessions:', e);
    }
  };

  useEffect(() => {
    fetchClients();
    fetchSessions();
  }, []);

  /** الأجهزة المسجلة فعلاً لحساب (بدون الجلسات المنتهاة التي تنتظر خروج أجهزتها) */
  const devicesOf = (uid: string) => (sessionsByUid[uid] || []).filter((d) => !d.terminated);
  const countByPlatform = (uid: string, p: DevicePlatform) => devicesOf(uid).filter((d) => platformOf(d) === p).length;
  const PLATFORM_SHORT: Record<DevicePlatform, string> = { android: 'أندرويد', web: 'ويب', windows: 'ويندوز' };

  // تحويل أي كلمات مرور قديمة (نصية) إلى تجزئات مشفرة في السحابة
  const handleSecurePasswords = async () => {
    setIsMigrating(true);
    setFeedback(null);
    try {
      const res = await secureAllPasswords();
      if (res.success) {
        setFeedback({
          type: 'success',
          message: res.count > 0
            ? `✅ تم تشفير كلمات مرور ${res.count} حساب بنجاح!`
            : '✅ جميع كلمات المرور مشفّرة مسبقاً، لا يوجد ما يحتاج تحويلاً.'
        });
        await fetchClients();
      } else {
        setFeedback({ type: 'error', message: res.error || 'تعذر تشفير كلمات المرور' });
      }
    } catch (err: any) {
      setFeedback({ type: 'error', message: err.message || 'حدث خطأ أثناء تشفير كلمات المرور' });
    } finally {
      setIsMigrating(false);
    }
  };

  const handleCreateClient = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);

    const cleanUsername = username.trim().toLowerCase();
    if (!cleanUsername) {
      setFeedback({ type: 'error', message: 'يرجى إدخال اسم المستخدم أو البريد الإلكتروني للزبون' });
      return;
    }
    if (!password || password.length < 6) {
      setFeedback({ type: 'error', message: 'يجب أن تكون كلمة المرور 6 خانات أو أكثر' });
      return;
    }

    setIsSubmitting(true);
    try {
      const now = new Date();
      let expiresAt: string | undefined = undefined;
      let isPerm = false;
      let subType: 'trial' | 'permanent' | 'monthly' | 'yearly' = 'trial';

      if (initialPlan === 'permanent') {
        isPerm = true;
        subType = 'permanent';
      } else if (initialPlan === 'monthly') {
        expiresAt = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000).toISOString();
        subType = 'monthly';
      } else if (initialPlan === 'yearly') {
        expiresAt = new Date(now.getTime() + 365 * 24 * 60 * 60 * 1000).toISOString();
        subType = 'yearly';
      } else {
        expiresAt = new Date(now.getTime() + 3 * 24 * 60 * 60 * 1000).toISOString();
        subType = 'trial';
      }

      const input: CreateClientInput = {
        username: cleanUsername,
        password,
        displayName: displayName.trim() || cleanUsername,
        storeName: storeName.trim() || `مخزن ${cleanUsername}`,
        phone: phone.trim()
      };

      // سحابة المحل المستقلة: نتحقق منها قبل إنشاء الحساب حتى لا يُنشأ حساب ناقص
      let cloudCfg: { url: string; anonKey: string; enabled: boolean } | null = null;
      let tablesReady = false;
      let cloudPrepError = '';
      const cloudToken = newCloudToken.trim();
      if (!newCloudUrl.trim() || !newCloudKey.trim()) throw new Error('كل حساب جديد يلزمه سحابة Supabase خاصة بمحله: أدخل رابط السحابة والمفتاح (والرمز لتجهيزها تلقائياً). بدونها لا يعمل الحساب.');
      if (cloudToken && getAdminKey().length < 16) throw new Error('لتجهيز السحابة بالرمز أدخل مفتاح الإدارة أولاً في صندوق «تعديلات سحابات المحلات» أعلى الجدول.');
      if (cloudToken && !(newCloudUrl.trim() && newCloudKey.trim())) throw new Error('أدخل رابط سحابة المحل ومفتاحها مع الرمز.');
      if (newCloudUrl.trim() || newCloudKey.trim()) {
        const cl = makeShopClient(newCloudUrl, newCloudKey);
        if (!cl) throw new Error('رابط سحابة المحل يجب أن يكون بصيغة https://xxxx.supabase.co والمفتاح (anon) غير صحيح.');
        const chk = await cl.from('documents').select('id').limit(1);
        tablesReady = !chk.error;
        if (chk.error && !/(PGRST205|42P01|does not exist|Could not find the table)/i.test(`${(chk.error as any).code} ${chk.error.message}`)) throw new Error(`تعذّر الاتصال بسحابة المحل، تحقق من الرابط والمفتاح. (${chk.error.message})`); // جدول documents الناقص يُنشأ لاحقاً بزر «رفع تعديلات السحابات»
        cloudCfg = { url: newCloudUrl.trim().replace(/\/+$/, ''), anonKey: newCloudKey.trim(), enabled: tablesReady && !cloudToken }; // لا تُفعَّل قبل تجهيز الجداول (مع الرمز تُفعَّل بعد نجاح التجهيز)
      }

      const newClient = await createClientAccount(input);

      if (cloudCfg) {
        await updateClientAccount({ uid: newClient.uid, cloud: cloudCfg } as any);
        setShopCloudCfg(newClient.uid, cloudCfg);
        if (cloudToken) {
          try {
            await shopAdminCall({ action: 'save_token', uid: newClient.uid, accessToken: cloudToken });
            const r = await shopAdminCall({ action: 'apply', uid: newClient.uid });
            if (r.failed || !r.ok) throw new Error(r.results?.[0]?.error || r.message || 'فشل تجهيز السحابة');
            const pr = await probeShopCloud(cloudCfg.url, cloudCfg.anonKey);
            if (!pr.ok) throw new Error(`بعد التجهيز ما زال المشروع غير متاح (${pr.reason})`);
            const on = { ...cloudCfg, enabled: true };
            await updateClientAccount({ uid: newClient.uid, cloud: on } as any);
            setShopCloudCfg(newClient.uid, on);
            cloudCfg = on;
          } catch (err: any) {
            cloudPrepError = err?.message || 'تعذر تجهيز السحابة';
          }
        }
      }

      if (initialPlan !== 'trial3') {
        await updateClientSubscription(newClient.uid, {
          action: isPerm ? 'set_permanent' : 'set_custom_date',
          customDate: expiresAt,
          isPermanent: isPerm,
        });
      }

      setFeedback({
        type: 'success',
        message: `تم إنشاء وتفعيل حساب الزبون (${newClient.displayName}) بنجاح! الصلاحية: ${
          isPerm ? '⭐ حساب دائمي مدى الحياة' : initialPlan === 'yearly' ? 'باقة سنوية (365 يوم)' : initialPlan === 'monthly' ? 'باقة شهرية (30 يوم)' : 'فترة تجريبية 3 أيام'
        }${cloudPrepError ? ` · ⚠️ أُنشئ الحساب لكن تجهيز السحابة فشل (${cloudPrepError}) — بقي على سحابتك، وأكمل من تعديل الحساب` : cloudCfg ? (cloudCfg.enabled ? ' · ☁️ رُبطت سحابة المحل المستقلة' : ' · ☁️ حُفظت سحابة المحل غير مفعّلة: جهّزها بزر «رفع تعديلات السحابات» ثم فعّلها من تعديل الحساب') : ''} · اسم الدخول: ${cleanUsername} · الرمز: ${password}`
      });

      setUsername('');
      setDisplayName('');
      setStoreName('');
      setPhone('');
      setPassword('');
      setInitialPlan('trial3');
      setNewCloudUrl('');
      setNewCloudKey('');
      setNewCloudToken('');

      fetchClients();
    } catch (err: any) {
      console.error("Error creating client:", err);
      let msg = err.message || 'حدث خطأ أثناء إنشاء حساب الزبون';
      if (err.code === 'auth/email-already-in-use') {
        msg = 'اسم المستخدم أو البريد مستخدم مسبقاً، يرجى اختيار اسم مستخدم آخر.';
      }
      setFeedback({ type: 'error', message: msg });
    } finally {
      setIsSubmitting(false);
    }
  };

  const openEditModal = (client: UserProfile) => {
    setEditingClient(client);
    setEditDisplayName(client.displayName || '');
    setEditStoreName(client.storeName || '');
    setEditPhone(client.phone || '');
    setEditPassword('');
    setEditIsActive(client.isActive !== false);
    setEditIsPermanent(client.isPermanent === true);
    setEditEnableShifts(client.enableShifts !== false);
    setEditEnableSalesReps(client.enableSalesReps === true);
    setEditEnableSupervisor(client.enableSupervisor !== false);
    setEditEnableEmployee(client.enableEmployee !== false);
    setEditEnableCustomerPriceChecker(client.enableCustomerPriceChecker !== false);
    setEditEnableTelegram(client.enableTelegram !== false);
    setEditEnableModernDesign(client.enableModernDesign !== false);
    setEditEnableWholesalePrice(client.enableWholesalePrice !== false);
    setEditEnableSpecialPrice(client.enableSpecialPrice !== false);
    setEditEnableAccounting(client.enableAccounting !== false);
    setEditEnableStaff(client.enableStaff !== false);
    setEditEnableCheckerPlus(client.enableCheckerPlus === true);
    setEditEnableSessions(client.enableSessions !== false);
    setEditTimers(((client as any).featureTimers as FeatureTimers) || {});
    setEditAiEnabled(true);
    setEditAiDaily('');
    const dl: any = (client as any).deviceLimits || {};
    setEditDeviceLimits({
      android: dl.android === undefined || dl.android === null ? '' : String(dl.android),
      web: dl.web === undefined || dl.web === null ? '' : String(dl.web),
      windows: dl.windows === undefined || dl.windows === null ? '' : String(dl.windows),
    });
    fetchSessions();
    getDocument('config', 'ai_scan_limits').then((d: any) => {
      const o = d?.perStore?.[client.uid];
      if (o) {
        setEditAiEnabled(o.enabled !== false);
        setEditAiDaily(o.daily !== undefined && o.daily !== null ? String(o.daily) : '');
      }
    }).catch(() => {});
    
    if (client.trialExpiresAt) {
      try {
        const d = new Date(client.trialExpiresAt);
        const yyyy = d.getFullYear();
        const mm = String(d.getMonth() + 1).padStart(2, '0');
        const dd = String(d.getDate()).padStart(2, '0');
        const hh = String(d.getHours()).padStart(2, '0');
        const min = String(d.getMinutes()).padStart(2, '0');
        setEditExpiresAt(`${yyyy}-${mm}-${dd}T${hh}:${min}`);
      } catch {
        setEditExpiresAt('');
      }
    } else {
      setEditExpiresAt('');
    }
  };

  const toLocalInput = (iso?: string) => {
    if (!iso) return '';
    const d = new Date(iso); if (isNaN(d.getTime())) return '';
    const z = (n: number) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}T${z(d.getHours())}:${z(d.getMinutes())}`;
  };
  const openTimer = (key: string) => {
    const w = editTimers[key];
    setTmFrom(toLocalInput(w?.from)); setTmTo(toLocalInput(w?.to)); setTimerKey(key);
  };
  const clockBtn = (key: string) => {
    const w = editTimers[key];
    const has = !!(w && (w.from || w.to));
    return (
      <button
        type="button"
        title={has ? 'مدة محددة — اضغط للتعديل' : 'تحديد مدة التفعيل (افتراضياً: مدى الحياة)'}
        aria-label="تحديد مدة التفعيل"
        onClick={(e) => { e.preventDefault(); e.stopPropagation(); openTimer(key); }}
        className={`ms-auto shrink-0 p-1 rounded-md border ${has ? 'bg-amber-500/20 border-amber-500/60 text-amber-300' : 'border-slate-600 text-slate-400 hover:text-slate-200'}`}
      >
        <Clock className="w-3.5 h-3.5" />
      </button>
    );
  };
  const applyPreset = (days: number | 'life') => {
    if (days === 'life') { setTmFrom(''); setTmTo(''); return; }
    const now = new Date(); const end = new Date(now.getTime() + days * 86400000);
    setTmFrom(toLocalInput(now.toISOString())); setTmTo(toLocalInput(end.toISOString()));
  };
  const saveTimer = () => {
    if (!timerKey) return;
    if (tmFrom && tmTo && Date.parse(tmTo) <= Date.parse(tmFrom)) { alert('وقت النهاية يجب أن يكون بعد البداية.'); return; }
    const next = { ...editTimers };
    if (!tmFrom && !tmTo) delete next[timerKey];
    else next[timerKey] = { ...(tmFrom ? { from: new Date(tmFrom).toISOString() } : {}), ...(tmTo ? { to: new Date(tmTo).toISOString() } : {}) };
    setEditTimers(next); setTimerKey(null);
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingClient) return;

    setIsSavingEdit(true);
    try {
      const updates: UpdateClientInput = {
        uid: editingClient.uid,
        displayName: editDisplayName.trim() || editingClient.username,
        storeName: editStoreName.trim() || editingClient.storeName,
        phone: editPhone.trim(),
        isActive: editIsActive,
        enableShifts: editEnableShifts,
        enableSalesReps: editEnableSalesReps,
        enableSupervisor: editEnableSupervisor,
        enableEmployee: editEnableEmployee,
        enableCustomerPriceChecker: editEnableCustomerPriceChecker,
        enableTelegram: editEnableTelegram,
        enableModernDesign: editEnableModernDesign,
        enableWholesalePrice: editEnableWholesalePrice,
        enableSpecialPrice: editEnableSpecialPrice,
        enableAccounting: editEnableAccounting,
        enableStaff: editEnableStaff,
        enableCheckerPlus: editEnableCheckerPlus,
        enableSessions: editEnableSessions,
        featureTimers: cleanTimers(editTimers),
        deviceLimits: (() => {
          const out: Record<string, number> = {};
          for (const p of DEVICE_PLATFORMS) {
            const raw = editDeviceLimits[p].trim();
            if (raw === '') continue;
            const n = Math.floor(Number(raw));
            if (Number.isFinite(n) && n >= 0) out[p] = Math.min(999, n);
          }
          return out;
        })(),
      };

      if (editPassword && editPassword.trim().length >= 6) {
        updates.password = editPassword.trim();
      }

      await updateClientAccount(updates);

      // مزامنة القيود مع وثيقة المتجر
      try {
        const storeDocId = `store_${editingClient.uid}`;
        const storeData = await getDocument('stores', storeDocId);
        if (storeData) {
          const currentSettings = storeData.settings || {};
          await setDocument('stores', storeDocId, {
            ...storeData,
            enableShifts: editEnableShifts,
            enableSalesReps: editEnableSalesReps,
            enableSupervisor: editEnableSupervisor,
            enableEmployee: editEnableEmployee,
            enableCustomerPriceChecker: editEnableCustomerPriceChecker,
            enableTelegram: editEnableTelegram,
            enableModernDesign: editEnableModernDesign,
            enableWholesalePrice: editEnableWholesalePrice,
            enableSpecialPrice: editEnableSpecialPrice,
            enableAccounting: editEnableAccounting,
            enableStaff: editEnableStaff,
            enableCheckerPlus: editEnableCheckerPlus,
            enableSessions: editEnableSessions,
            featureTimers: cleanTimers(editTimers),
            settings: {
              ...currentSettings,
              enableShifts: editEnableShifts,
              enableSalesReps: editEnableSalesReps,
              enableSupervisor: editEnableSupervisor,
              enableEmployee: editEnableEmployee,
              enableCustomerPriceChecker: editEnableCustomerPriceChecker,
              enableTelegram: editEnableTelegram,
              enableModernDesign: editEnableModernDesign,
              enableWholesalePrice: editEnableWholesalePrice,
              enableSpecialPrice: editEnableSpecialPrice,
              enableAccounting: editEnableAccounting,
              enableStaff: editEnableStaff,
              enableCheckerPlus: editEnableCheckerPlus,
              enableSessions: editEnableSessions,
              featureTimers: cleanTimers(editTimers),
            }
          });
        }
      } catch (e) {
        console.warn('Could not sync restrictions directly to store document:', e);
      }

      try {
        const cfg: any = (await getDocument('config', 'ai_scan_limits')) || {};
        const per = { ...(cfg.perStore || {}) };
        const dn = editAiDaily.trim() === '' ? undefined : Math.max(0, Math.min(1000, Math.floor(Number(editAiDaily) || 0)));
        if (editAiEnabled && dn === undefined) delete per[editingClient.uid];
        else per[editingClient.uid] = { enabled: editAiEnabled, ...(dn !== undefined ? { daily: dn } : {}) };
        await setDocument('config', 'ai_scan_limits', { ...cfg, perStore: per });
      } catch (e) {
        console.warn('Could not save AI scan limits for store:', e);
      }

      if (editIsPermanent) {
        await updateClientSubscription(editingClient.uid, {
          action: 'set_permanent',
          isPermanent: true,
        });
      } else if (editExpiresAt) {
        await updateClientSubscription(editingClient.uid, {
          action: 'set_custom_date',
          customDate: new Date(editExpiresAt).toISOString(),
          isPermanent: false,
        });
      }

      setFeedback({
        type: 'success',
        message: `تم تحديث بيانات حساب الزبون (${updates.displayName}) وصلاحية الاشتراك بنجاح.`
      });

      setEditingClient(null);
      fetchClients();
    } catch (err: any) {
      console.error("Error updating client:", err);
      setFeedback({ type: 'error', message: err.message || 'فشل حفظ تعديلات الحساب' });
    } finally {
      setIsSavingEdit(false);
    }
  };

  const handleQuickExtend = async (client: UserProfile, days: number) => {
    setActionLoadingUid(client.uid);
    try {
      const res = await updateClientSubscription(client.uid, {
        action: 'extend_days',
        days
      });
      if (res.success) {
        setFeedback({
          type: 'success',
          message: `✅ تم تمديد صلاحية حساب (${client.displayName || client.username}) بنجاح (+${days} يوم).`
        });
        await fetchClients();
      } else {
        setFeedback({ type: 'error', message: res.error || 'فشل تمديد الحساب' });
      }
    } catch (err: any) {
      setFeedback({ type: 'error', message: err.message || 'فشل تمديد الحساب' });
    } finally {
      setActionLoadingUid(null);
    }
  };

  const handleQuickSetPermanent = async (client: UserProfile) => {
    setActionLoadingUid(client.uid);
    try {
      const res = await updateClientSubscription(client.uid, {
        action: 'set_permanent',
        isPermanent: true
      });
      if (res.success) {
        setFeedback({
          type: 'success',
          message: `⭐ تم تحويل حساب (${client.displayName || client.username}) إلى حساب دائمي مدى الحياة بنجاح!`
        });
        await fetchClients();
      } else {
        setFeedback({ type: 'error', message: res.error || 'فشل تحويل الحساب لدائمي' });
      }
    } catch (err: any) {
      setFeedback({ type: 'error', message: err.message || 'فشل تحويل الحساب لدائمي' });
    } finally {
      setActionLoadingUid(null);
    }
  };

  const handleDeleteClient = (client: UserProfile) => {
    setClientToDelete(client);
  };

  const confirmDeleteClientAction = async () => {
    if (!clientToDelete) return;
    setIsDeleting(true);

    try {
      await deleteClientAccount(clientToDelete.uid);
      setFeedback({
        type: 'success',
        message: `تم حذف حساب الزبون (${clientToDelete.displayName || clientToDelete.username}) نهائياً.`
      });
      setClients(prev => prev.filter(c => c.uid !== clientToDelete.uid));
      setClientToDelete(null);
    } catch (err: any) {
      console.error("Error deleting client:", err);
      setFeedback({ type: 'error', message: err.message || 'فشل حذف الحساب' });
    } finally {
      setIsDeleting(false);
    }
  };

  const handleToggleStatus = async (client: UserProfile) => {
    const nextStatus = client.isActive === false ? true : false;
    try {
      await toggleClientAccountStatus(client.uid, nextStatus);
      setClients(prev => prev.map(c => c.uid === client.uid ? { ...c, isActive: nextStatus } : c));
      setFeedback({
        type: 'success',
        message: `تم ${nextStatus ? 'تفعيل' : 'إيقاف وتعطيل'} حساب (${client.displayName}) بنجاح.`
      });
    } catch (err: any) {
      setFeedback({
        type: 'error',
        message: err?.message || 'فشل تغيير حالة الحساب'
      });
    }
  };

  const filteredClients = clients.filter(c => {
    const q = searchQuery.toLowerCase().trim();
    if (!q) return true;
    return (
      c.displayName?.toLowerCase().includes(q) ||
      c.username?.toLowerCase().includes(q) ||
      c.storeName?.toLowerCase().includes(q) ||
      c.phone?.includes(q)
    );
  });

  return (
    <div className="bg-slate-900 text-white rounded-2xl border border-emerald-500/40 shadow-xl p-5 sm:p-6 space-y-6">
      
      <AiScanLimitsCard clients={clients as any} />

      {/* Admin Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 border-b border-slate-800 pb-4">
        <div className="flex items-center gap-3">
          <div className="w-12 h-12 rounded-xl bg-gradient-to-tr from-emerald-600 to-teal-500 flex items-center justify-center text-white shadow-lg shrink-0">
            <ShieldCheck className="w-6 h-6" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-lg font-black text-white">لوحة تحكم المدير العام</h2>
              <span className="bg-emerald-500/20 border border-emerald-500/50 text-emerald-300 text-[10px] font-black px-2 py-0.5 rounded-full">
                صلاحية الإدارة العليا (Admin)
              </span>
            </div>
            <p className="text-xs text-slate-400 mt-0.5">
              الحساب المرخص: <span className="text-emerald-400 font-mono font-bold">{ADMIN_EMAIL}</span>
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 self-start sm:self-center">
          {/* زر تشفير كلمات المرور القديمة */}
          <button
            type="button"
            onClick={handleSecurePasswords}
            disabled={isMigrating || isLoading}
            className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-xs font-bold transition flex items-center gap-1.5 cursor-pointer shadow-md"
            title="تحويل أي كلمات مرور قديمة إلى صيغة مشفرة"
          >
            <Zap className={`w-3.5 h-3.5 ${isMigrating ? 'animate-pulse text-amber-300' : ''}`} />
            <span>{isMigrating ? 'جاري التشفير...' : 'تشفير كلمات المرور'}</span>
          </button>

          {/* زر التحديث */}
          <button
            type="button"
            onClick={fetchClients}
            disabled={isLoading || isMigrating}
            className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-bold border border-slate-700 transition flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin text-emerald-400' : ''}`} />
            <span>تحديث قائمة الزبائن</span>
          </button>
        </div>
      </div>

      {/* Feedback Alert */}
      {feedback && (
        <div className={`p-3.5 rounded-xl text-xs font-bold flex items-center gap-2 border ${
          feedback.type === 'success' 
            ? 'bg-emerald-950/80 border-emerald-500/60 text-emerald-300' 
            : 'bg-rose-950/80 border-rose-500/60 text-rose-300'
        }`}>
          {feedback.type === 'success' ? <CheckCircle className="w-4 h-4 shrink-0" /> : <AlertCircle className="w-4 h-4 shrink-0" />}
          <span className="flex-1">{feedback.message}</span>
          <button 
            type="button" 
            onClick={() => setFeedback(null)} 
            className="p-1 hover:bg-white/10 rounded cursor-pointer text-slate-400"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Create New Client Account Form */}
      <div className="bg-slate-800/80 border border-slate-700 rounded-xl p-4 sm:p-5 space-y-4">
        <div className="flex items-center gap-2 text-sm font-bold text-emerald-400">
          <UserPlus className="w-4 h-4" />
          <span>إنشاء حساب زبون جديد (إصدار ترخيص مستخدم)</span>
        </div>

        <form onSubmit={handleCreateClient} className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-bold text-slate-300 mb-1">
                اسم المستخدم للزبون <span className="text-rose-400">*</span>
              </label>
              <div className="relative">
                <User className="w-3.5 h-3.5 text-slate-500 absolute right-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  required
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="مثال: ahmed_store"
                  className="w-full pl-3 pr-9 py-2 text-xs font-bold bg-slate-900 border border-slate-700 rounded-lg text-white focus:outline-none focus:border-emerald-500"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-300 mb-1">
                رمز الحساب (كلمة المرور) <span className="text-rose-400">*</span>
              </label>
              <div className="relative">
                <Lock className="w-3.5 h-3.5 text-slate-500 absolute right-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  required
                  minLength={6}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="6 أحرف أو أرقام على الأقل"
                  className="w-full pl-3 pr-9 py-2 text-xs font-bold bg-slate-900 border border-slate-700 rounded-lg text-white focus:outline-none focus:border-emerald-500 font-mono"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-300 mb-1">
                اسم المحل أو المخزن
              </label>
              <div className="relative">
                <Store className="w-3.5 h-3.5 text-slate-500 absolute right-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={storeName}
                  onChange={(e) => setStoreName(e.target.value)}
                  placeholder="مثال: أسواق النور للمواد الغذائية"
                  className="w-full pl-3 pr-9 py-2 text-xs bg-slate-900 border border-slate-700 rounded-lg text-white focus:outline-none focus:border-emerald-500"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-300 mb-1">
                اسم صاحب المحل / الزبون
              </label>
              <input
                type="text"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder="مثال: أحمد عبد الله"
                className="w-full px-3 py-2 text-xs bg-slate-900 border border-slate-700 rounded-lg text-white focus:outline-none focus:border-emerald-500"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-300 mb-1">
                رقم الهاتف (اختياري)
              </label>
              <div className="relative">
                <Phone className="w-3.5 h-3.5 text-slate-500 absolute right-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="0770xxxxxxx"
                  className="w-full pl-3 pr-9 py-2 text-xs bg-slate-900 border border-slate-700 rounded-lg text-white focus:outline-none focus:border-emerald-500 text-left"
                  dir="ltr"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-300 mb-1">
                صلاحية الحساب الأولية
              </label>
              <select
                value={initialPlan}
                onChange={(e) => setInitialPlan(e.target.value as any)}
                className="w-full px-3 py-2 text-xs font-bold bg-slate-900 border border-slate-700 rounded-lg text-amber-300 focus:outline-none focus:border-amber-500"
              >
                <option value="trial3">فترة تجريبية 3 أيام (افتراضي)</option>
                <option value="permanent">حساب دائمي مدى الحياة ⭐</option>
                <option value="monthly">باقة شهرية (30 يوم)</option>
                <option value="yearly">باقة سنوية (365 يوم)</option>
              </select>
            </div>

            <div className="sm:col-span-2 md:col-span-3 p-3 rounded-lg border border-sky-700/50 bg-sky-950/20 space-y-2" data-testid="create-cloud-fields">
              <div className="text-xs font-bold text-sky-300">☁️ سحابة مستقلة للمحل (إلزامي للحساب الجديد): رابط مشروع Supabase الخاص بالمحل ومفتاحه</div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                <input dir="ltr" value={newCloudUrl} onChange={(e) => setNewCloudUrl(e.target.value)} placeholder="https://xxxxxxxx.supabase.co" data-testid="create-cloud-url" className="w-full px-3 py-2 text-xs font-mono bg-slate-900 border border-slate-700 rounded-lg text-slate-200 focus:outline-none focus:border-sky-500" />
                <input dir="ltr" value={newCloudKey} onChange={(e) => setNewCloudKey(e.target.value)} placeholder="anon / publishable key" data-testid="create-cloud-key" className="w-full px-3 py-2 text-xs font-mono bg-slate-900 border border-slate-700 rounded-lg text-slate-200 focus:outline-none focus:border-sky-500" />
              </div>
              <input type="password" dir="ltr" value={newCloudToken} onChange={(e) => setNewCloudToken(e.target.value)} placeholder="رمز وصول Supabase (sbp_...) — اختياري: يجهّز الجداول ويفعّل السحابة تلقائياً" data-testid="create-cloud-token" className="w-full px-3 py-2 text-xs font-mono bg-slate-900 border border-slate-700 rounded-lg text-slate-200 focus:outline-none focus:border-sky-500" />
              <p className="text-[11px] text-slate-400">إلزامي لكل حساب جديد: بدون سحابة لا يعمل الحساب ولا يُحفظ شيء في سحابتك الرئيسية. يُختبر الاتصال قبل الإنشاء، ثم تُربط وتُفعَّل (مع الرمز تُجهَّز الجداول تلقائياً). لا تضع مفتاح service_role أبداً.</p>
            </div>

            <div className="flex items-end sm:col-span-2 md:col-span-3">
              <button
                type="submit"
                disabled={isSubmitting}
                className="w-full py-2.5 px-4 bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 disabled:opacity-50 text-white font-bold text-xs rounded-lg shadow-sm transition flex items-center justify-center gap-1.5 cursor-pointer"
              >
                {isSubmitting ? (
                  <>
                    <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                    <span>جاري إنشاء وتفعيل الحساب...</span>
                  </>
                ) : (
                  <>
                    <UserPlus className="w-3.5 h-3.5" />
                    <span>إنشاء حساب الزبون وتفعيله الآن</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </form>
      </div>

      {/* Clients Accounts Table */}
      <div className="space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
          <div className="flex items-center gap-2">
            <Users className="w-4 h-4 text-emerald-400" />
            <h3 className="text-sm font-bold text-white">حسابات الزبائن المسجلة في النظام ({clients.length})</h3>
          </div>

          <div className="relative w-full sm:w-64">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="ابحث بالاسم، المحل، أو الرمز..."
              className="w-full pl-3 pr-8 py-1.5 text-xs bg-slate-800 border border-slate-700 rounded-lg text-white focus:outline-none focus:border-emerald-500"
            />
          </div>
        </div>

        <ShopCloudAlerts />
      <ShopCloudPush />
        <AppReleaseBox />

        <div className="overflow-x-auto rounded-xl border border-slate-800 bg-slate-800/40">
          <table className="w-full text-right text-xs">
            <thead className="bg-slate-800/90 text-slate-300 font-bold border-b border-slate-700">
              <tr>
                <th className="py-2.5 px-3">اسم الزبون</th>
                <th className="py-2.5 px-3">اسم المستخدم / الحساب</th>
                <th className="py-2.5 px-3">اسم المحل</th>
                <th className="py-2.5 px-3">الهاتف</th>
                <th className="py-2.5 px-3 text-center">رمز الحساب (كلمة المرور)</th>
                <th className="py-2.5 px-3 text-center">الاشتراك والصلاحية</th>
                <th className="py-2.5 px-3 text-center">الأجهزة المسجلة</th>
                <th className="py-2.5 px-3 text-center">حالة الحساب</th>
                <th className="py-2.5 px-3 text-center">الإجراءات والتحكم</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800">
              {filteredClients.length === 0 ? (
                <tr>
                  <td colSpan={9} className="py-8 text-center text-slate-400">
                    لا توجد حسابات زبائن مسجلة بعد. استخدم النموذج أعلاه لإنشاء حساب جديد أو اضغط زر الترحيل لنقل حساباتك القديمة.
                  </td>
                </tr>
              ) : (
                filteredClients.map((client) => {
                  const isActive = client.isActive !== false;
                  const isActionLoading = actionLoadingUid === client.uid;

                  return (
                    <tr key={client.uid} className="hover:bg-slate-800/60 transition">
                      <td className="py-2.5 px-3 font-bold text-white">
                        {client.displayName}
                      </td>
                      <td className="py-2.5 px-3 font-mono text-emerald-300">
                        {client.username}
                      </td>
                      <td className="py-2.5 px-3 text-slate-300">
                        {client.storeName || '-'}
                      </td>
                      <td className="py-2.5 px-3 font-mono text-slate-400 text-left" dir="ltr">
                        {client.phone || '-'}
                      </td>
                      
                      {/* Password Field Column: كلمات المرور مشفرة ولا يمكن عرضها، يمكن فقط تعيين كلمة جديدة من زر التعديل */}
                      <td className="py-2.5 px-3 text-center">
                        {client.hasPassword ? (
                          <span className="inline-flex items-center gap-1.5 bg-slate-900 border border-slate-700/80 rounded-lg px-2.5 py-1 text-[11px] font-bold text-emerald-300">
                            <KeyRound className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                            مشفّرة 🔒
                          </span>
                        ) : (
                          <span className="text-rose-300 font-mono text-[11px] bg-rose-950/40 px-2 py-0.5 rounded border border-rose-500/40">
                            بلا كلمة مرور
                          </span>
                        )}
                      </td>

                      {/* Subscription & Trial Column */}
                      <td className="py-2.5 px-3 text-center">
                        <div className="flex flex-col items-center gap-1">
                          {client.isPermanent ? (
                            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-black bg-gradient-to-r from-amber-500/20 via-yellow-500/20 to-amber-500/20 text-amber-300 border border-amber-500/40 shadow-xs">
                              <Crown className="w-3 h-3 text-amber-400 shrink-0" />
                              <span>دائمي مدى الحياة</span>
                            </span>
                          ) : (
                            (() => {
                              const expMs = client.trialExpiresAt ? new Date(client.trialExpiresAt).getTime() : 0;
                              const diffMs = expMs - Date.now();
                              const isExp = diffMs <= 0;
                              const daysLeft = Math.ceil(diffMs / (1000 * 60 * 60 * 24));
                              const expDateStr = client.trialExpiresAt ? new Date(client.trialExpiresAt).toLocaleDateString('ar-IQ', { month: 'numeric', day: 'numeric', year: 'numeric' }) : '';

                              return (
                                <>
                                  <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-black border ${
                                    isExp 
                                      ? 'bg-rose-500/20 text-rose-300 border-rose-500/40' 
                                      : daysLeft <= 1 
                                      ? 'bg-amber-500/20 text-amber-300 border-amber-500/40'
                                      : 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'
                                  }`}>
                                    <Clock className="w-3 h-3 shrink-0" />
                                    <span>{isExp ? 'منتهي الصلاحية' : `تجريبي: متبقي ${daysLeft} يوم`}</span>
                                  </span>
                                  {expDateStr && (
                                    <span className="text-[10px] text-slate-400 font-mono" dir="ltr">
                                      ينتهي: {expDateStr}
                                    </span>
                                  )}
                                </>
                              );
                            })()
                          )}

                          <div className="flex items-center gap-1 mt-0.5">
                            <button
                              type="button"
                              disabled={isActionLoading}
                              onClick={() => handleQuickExtend(client, 3)}
                              className="px-1.5 py-0.5 text-[10px] font-bold rounded bg-blue-950/70 hover:bg-blue-900 text-blue-300 border border-blue-800/80 transition cursor-pointer"
                              title="تمديد 3 أيام إضافية"
                            >
                              +3 أيام
                            </button>
                            <button
                              type="button"
                              disabled={isActionLoading}
                              onClick={() => handleQuickExtend(client, 7)}
                              className="px-1.5 py-0.5 text-[10px] font-bold rounded bg-indigo-950/70 hover:bg-indigo-900 text-indigo-300 border border-indigo-800/80 transition cursor-pointer"
                              title="تمديد أسبوع كامل (7 أيام)"
                            >
                              +7 أيام
                            </button>
                            <button
                              type="button"
                              disabled={isActionLoading}
                              onClick={() => handleQuickExtend(client, 30)}
                              className="px-1.5 py-0.5 text-[10px] font-bold rounded bg-teal-950/70 hover:bg-teal-900 text-teal-300 border border-teal-800/80 transition cursor-pointer"
                              title="تمديد شهر كامل (30 يوماً)"
                            >
                              +30 يوم
                            </button>
                            {!client.isPermanent && (
                              <button
                                type="button"
                                disabled={isActionLoading}
                                onClick={() => handleQuickSetPermanent(client)}
                                className="px-1.5 py-0.5 text-[10px] font-black rounded bg-gradient-to-r from-amber-500/30 to-yellow-500/30 hover:from-amber-500/50 hover:to-yellow-500/50 text-amber-200 border border-amber-500/60 transition cursor-pointer"
                                title="تحويل الحساب إلى دائمي مدى الحياة بنقرة واحدة"
                              >
                                ⭐ دائمي
                              </button>
                            )}
                          </div>
                        </div>
                      </td>

                      <td className="py-2.5 px-3 text-center">
                        {(() => {
                          const devs = devicesOf(client.uid);
                          const online = devs.filter((d) => isSessionOnline(d.lastActive)).length;
                          const lim: any = (client as any).deviceLimits || {};
                          return (
                            <button
                              type="button"
                              onClick={() => openEditModal(client)}
                              className="inline-flex flex-col items-center gap-1 cursor-pointer"
                              title="عدد الأجهزة المسجلة وحدودها — اضغط للتعديل"
                            >
                              <span className="px-2 py-0.5 rounded-full text-[11px] font-black bg-sky-500/20 text-sky-300 border border-sky-500/40">
                                {devs.length} جهاز{online > 0 ? ` · ${online} متصل` : ''}
                              </span>
                              <span className="flex flex-wrap justify-center gap-1">
                                {DEVICE_PLATFORMS.map((p) => {
                                  const n = countByPlatform(client.uid, p);
                                  const l = lim[p];
                                  if (n === 0 && l === undefined) return null;
                                  const full = l !== undefined && n >= l;
                                  return (
                                    <span key={p} className={`px-1.5 py-0.5 rounded text-[10px] font-bold border ${full ? 'bg-rose-500/20 text-rose-300 border-rose-500/40' : 'bg-slate-900 text-slate-300 border-slate-700'}`}>
                                      {PLATFORM_SHORT[p]} {n}{l !== undefined ? `/${l}` : ''}
                                    </span>
                                  );
                                })}
                              </span>
                            </button>
                          );
                        })()}
                      </td>

                      <td className="py-2.5 px-3 text-center">
                        <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                          isActive 
                            ? 'bg-emerald-500/20 text-emerald-300' 
                            : 'bg-rose-500/20 text-rose-300'
                        }`}>
                          {isActive ? 'مفعل نشط' : 'معطل'}
                        </span>
                      </td>

                      <td className="py-2.5 px-3 text-center">
                        <div className="flex items-center justify-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => openEditModal(client)}
                            className="p-1.5 rounded-lg text-xs font-bold transition cursor-pointer bg-blue-950/70 hover:bg-blue-900 text-blue-300 border border-blue-800/70"
                            title="تعديل بيانات الحساب وكلمة المرور"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>

                          <button
                            type="button"
                            onClick={() => handleToggleStatus(client)}
                            className={`p-1.5 rounded-lg text-xs font-bold transition cursor-pointer ${
                              isActive
                                ? 'bg-amber-950/70 hover:bg-amber-900 text-amber-300 border border-amber-800/70'
                                : 'bg-emerald-950/70 hover:bg-emerald-900 text-emerald-300 border border-emerald-800/70'
                            }`}
                            title={isActive ? 'تعطيل الحساب' : 'إعادة تفعيل الحساب'}
                          >
                            <Power className="w-3.5 h-3.5" />
                          </button>

                          {client.role === 'admin' || client.uid === 'admin_master_001' || client.email?.toLowerCase() === ADMIN_EMAIL.toLowerCase() ? (
                            <span 
                              className="p-1.5 rounded-lg text-xs font-bold bg-emerald-950/40 text-emerald-400 border border-emerald-800/40"
                              title="حساب المدير العام الرئيسي محمي"
                            >
                              <ShieldCheck className="w-3.5 h-3.5" />
                            </span>
                          ) : (
                            <button
                              type="button"
                              onClick={() => handleDeleteClient(client)}
                              className="p-1.5 rounded-lg text-xs font-bold transition cursor-pointer bg-rose-950/70 hover:bg-rose-900 text-rose-300 border border-rose-800/70"
                              title="حذف الحساب نهائياً من النظام ومسح بياناته"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Delete Confirmation Modal */}
      {clientToDelete && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-xs flex items-center justify-center p-4" dir="rtl">
          <div className="bg-slate-900 border border-rose-500/50 rounded-2xl w-full max-w-md p-6 shadow-2xl space-y-4">
            <div className="flex items-center gap-3 border-b border-slate-800 pb-3">
              <div className="w-10 h-10 rounded-xl bg-rose-500/20 text-rose-400 flex items-center justify-center shrink-0">
                <Trash2 className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-base font-black text-white">تأكيد حذف الحساب نهائياً</h3>
                <p className="text-xs text-rose-400 mt-0.5">إجراء نهائي لا يمكن التراجع عنه</p>
              </div>
            </div>

            <div className="bg-slate-800/80 border border-slate-700 rounded-xl p-4 space-y-2 text-xs">
              <div className="flex items-center justify-between">
                <span className="text-slate-400">اسم صاحب الحساب:</span>
                <span className="text-white font-bold">{clientToDelete.displayName}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-400">اسم الدخول:</span>
                <span className="text-emerald-400 font-mono font-bold">{clientToDelete.username}</span>
              </div>
              {clientToDelete.storeName && (
                <div className="flex items-center justify-between">
                  <span className="text-slate-400">اسم المتجر / المحل:</span>
                  <span className="text-slate-200">{clientToDelete.storeName}</span>
                </div>
              )}
            </div>

            <div className="bg-rose-950/40 border border-rose-800/60 rounded-xl p-3 text-xs text-rose-200 leading-relaxed">
              ⚠️ تنبيه: سيتم مسح هذا الحساب ومخزنه وقوائمه وبياناته من السيرفر نهائياً ولن يتمكن الزبون من تسجيل الدخول بعد الآن.
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-800">
              <button
                type="button"
                onClick={() => setClientToDelete(null)}
                disabled={isDeleting}
                className="px-4 py-2 rounded-xl text-xs font-bold text-slate-300 hover:text-white bg-slate-800 hover:bg-slate-700 transition cursor-pointer"
              >
                إلغاء وتراجع
              </button>
              <button
                type="button"
                onClick={confirmDeleteClientAction}
                disabled={isDeleting}
                className="px-5 py-2 rounded-xl text-xs font-bold text-white bg-rose-600 hover:bg-rose-700 transition flex items-center gap-2 cursor-pointer shadow-lg disabled:opacity-50"
              >
                {isDeleting ? (
                  <>
                    <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                    <span>جاري الحذف...</span>
                  </>
                ) : (
                  <>
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>نعم، احذف الحساب الآن</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Edit Client Account Modal */}
      {editingClient && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-slate-900 border border-slate-700 rounded-2xl w-full max-w-lg p-5 sm:p-6 shadow-2xl space-y-4">
            
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <div className="flex items-center gap-2 text-emerald-400 font-bold">
                <Pencil className="w-4 h-4" />
                <h3 className="text-sm font-black text-white">
                  تعديل بيانات الحساب: <span className="text-emerald-400 font-mono">{editingClient.username}</span>
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setEditingClient(null)}
                className="p-1 text-slate-400 hover:text-white rounded-lg hover:bg-slate-800 transition cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveEdit} className="space-y-3.5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-300 mb-1">
                    اسم صاحب المحل / الزبون
                  </label>
                  <input
                    type="text"
                    required
                    value={editDisplayName}
                    onChange={(e) => setEditDisplayName(e.target.value)}
                    className="w-full px-3 py-2 text-xs bg-slate-800 border border-slate-700 rounded-lg text-white focus:outline-none focus:border-emerald-500 font-bold"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-300 mb-1">
                    اسم المحل أو المخزن
                  </label>
                  <input
                    type="text"
                    value={editStoreName}
                    onChange={(e) => setEditStoreName(e.target.value)}
                    className="w-full px-3 py-2 text-xs bg-slate-800 border border-slate-700 rounded-lg text-white focus:outline-none focus:border-emerald-500"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-300 mb-1">
                    رقم الهاتف
                  </label>
                  <input
                    type="text"
                    value={editPhone}
                    onChange={(e) => setEditPhone(e.target.value)}
                    className="w-full px-3 py-2 text-xs bg-slate-800 border border-slate-700 rounded-lg text-white focus:outline-none focus:border-emerald-500 font-mono text-left"
                    dir="ltr"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-300 mb-1 flex items-center justify-between">
                    <span>كلمة مرور جديدة</span>
                    <span className="text-[10px] text-emerald-400 font-mono">اتركها فارغة لعدم التغيير</span>
                  </label>
                  <div className="relative">
                    <KeyRound className="w-3.5 h-3.5 text-amber-400 absolute right-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      minLength={6}
                      value={editPassword}
                      onChange={(e) => setEditPassword(e.target.value)}
                      placeholder="6 خانات على الأقل"
                      autoComplete="new-password"
                      className="w-full pl-3 pr-9 py-2 text-xs bg-slate-800 border border-slate-700 rounded-lg text-emerald-300 font-bold focus:outline-none focus:border-emerald-500 font-mono"
                    />
                  </div>
                </div>
              </div>

              {/* Subscription & Trial Management Section */}
              <div className="bg-slate-800/90 p-3.5 rounded-xl border border-amber-500/30 space-y-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-1.5 text-xs font-bold text-amber-300">
                    <Crown className="w-4 h-4 text-amber-400" />
                    <span>إدارة صلاحية واشتراك الحساب:</span>
                  </div>
                  <label className="flex items-center gap-1.5 text-xs font-bold text-amber-300 cursor-pointer bg-amber-500/10 px-2.5 py-1 rounded-lg border border-amber-500/30">
                    <input
                      type="checkbox"
                      checked={editIsPermanent}
                      onChange={(e) => setEditIsPermanent(e.target.checked)}
                      className="accent-amber-500 w-3.5 h-3.5 cursor-pointer"
                    />
                    <span>حساب دائمي مدى الحياة ⭐</span>
                  </label>
                </div>

                {!editIsPermanent ? (
                  <div className="space-y-2 pt-1 border-t border-slate-700/60">
                    <div>
                      <label className="block text-[11px] font-bold text-slate-300 mb-1">
                        تاريخ ووقت انتهاء الصلاحية المحدد:
                      </label>
                      <input
                        type="datetime-local"
                        value={editExpiresAt}
                        onChange={(e) => setEditExpiresAt(e.target.value)}
                        className="w-full px-3 py-1.5 text-xs bg-slate-900 border border-slate-700 rounded-lg text-amber-200 focus:outline-none focus:border-amber-500 font-mono"
                      />
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5 pt-1">
                      <span className="text-[11px] text-slate-400">خيارات التمديد السريع:</span>
                      <button
                        type="button"
                        onClick={() => {
                          const base = editExpiresAt ? new Date(editExpiresAt) : new Date();
                          const next = new Date(Math.max(base.getTime(), Date.now()) + 3 * 24 * 60 * 60 * 1000);
                          setEditExpiresAt(next.toISOString().slice(0, 16));
                        }}
                        className="px-2 py-0.5 text-[11px] font-bold rounded bg-blue-900/60 hover:bg-blue-800 text-blue-200 border border-blue-700 cursor-pointer"
                      >
                        +3 أيام
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          const base = editExpiresAt ? new Date(editExpiresAt) : new Date();
                          const next = new Date(Math.max(base.getTime(), Date.now()) + 7 * 24 * 60 * 60 * 1000);
                          setEditExpiresAt(next.toISOString().slice(0, 16));
                        }}
                        className="px-2 py-0.5 text-[11px] font-bold rounded bg-indigo-900/60 hover:bg-indigo-800 text-indigo-200 border border-indigo-700 cursor-pointer"
                      >
                        +7 أيام
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          const base = editExpiresAt ? new Date(editExpiresAt) : new Date();
                          const next = new Date(Math.max(base.getTime(), Date.now()) + 30 * 24 * 60 * 60 * 1000);
                          setEditExpiresAt(next.toISOString().slice(0, 16));
                        }}
                        className="px-2 py-0.5 text-[11px] font-bold rounded bg-teal-900/60 hover:bg-teal-800 text-teal-200 border border-teal-700 cursor-pointer"
                      >
                        + شهر (30 يوم)
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          const base = editExpiresAt ? new Date(editExpiresAt) : new Date();
                          const next = new Date(Math.max(base.getTime(), Date.now()) + 365 * 24 * 60 * 60 * 1000);
                          setEditExpiresAt(next.toISOString().slice(0, 16));
                        }}
                        className="px-2 py-0.5 text-[11px] font-bold rounded bg-emerald-900/60 hover:bg-emerald-800 text-emerald-200 border border-emerald-700 cursor-pointer"
                      >
                        + سنة (365 يوم)
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="p-2.5 rounded-lg bg-amber-950/40 border border-amber-500/30 text-amber-200 text-xs font-bold flex items-center gap-2">
                    <Sparkles className="w-4 h-4 text-amber-400 shrink-0" />
                    <span>تم تفعيل الحساب الدائمي مدى الحياة لهذا العميل. لن يتم تسجيل الخروج التلقائي مطلقاً.</span>
                  </div>
                )}
              </div>

              {/* Dynamic Feature Restrictions Section */}
              <div className="bg-slate-800/80 p-3.5 rounded-xl border border-indigo-500/30 space-y-2.5">
                <div className="flex items-center gap-1.5 text-xs font-bold text-indigo-300">
                  <ShieldCheck className="w-4 h-4 text-indigo-400" />
                  <span>التحكم في قيود وميزات هذا المتجر (إلغاء أو تفعيل):</span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1 text-xs">
                  <label className="flex items-center gap-2 p-2 rounded-lg bg-slate-900/60 border border-slate-700/60 cursor-pointer hover:border-slate-600">
                    <input
                      type="checkbox"
                      checked={editEnableShifts}
                      onChange={(e) => setEditEnableShifts(e.target.checked)}
                      className="accent-emerald-500 w-3.5 h-3.5"
                    />
                    <span className="font-bold text-slate-200">الشفتات</span>
                  {clockBtn('enableShifts')}
                  </label>

                  <label className="flex items-center gap-2 p-2 rounded-lg bg-slate-900/60 border border-slate-700/60 cursor-pointer hover:border-slate-600">
                    <input
                      type="checkbox"
                      checked={editEnableSalesReps}
                      onChange={(e) => setEditEnableSalesReps(e.target.checked)}
                      className="accent-indigo-500 w-3.5 h-3.5"
                    />
                    <span className="font-bold text-slate-200">نظام المندوبين والأرباح</span>
                  {clockBtn('enableSalesReps')}
                  </label>

                  <label className="flex items-center gap-2 p-2 rounded-lg bg-slate-900/60 border border-slate-700/60 cursor-pointer hover:border-slate-600">
                    <input
                      type="checkbox"
                      checked={editEnableSupervisor}
                      onChange={(e) => setEditEnableSupervisor(e.target.checked)}
                      className="accent-blue-500 w-3.5 h-3.5"
                    />
                    <span className="font-bold text-slate-200">جلسة المشرف</span>
                  {clockBtn('enableSupervisor')}
                  </label>

                  <label className="flex items-center gap-2 p-2 rounded-lg bg-slate-900/60 border border-slate-700/60 cursor-pointer hover:border-slate-600">
                    <input
                      type="checkbox"
                      checked={editEnableEmployee}
                      onChange={(e) => setEditEnableEmployee(e.target.checked)}
                      className="accent-emerald-500 w-3.5 h-3.5"
                    />
                    <span className="font-bold text-slate-200">جلسة الموظف (الكاشير)</span>
                  {clockBtn('enableEmployee')}
                  </label>

                  <label className="sm:col-span-2 flex items-center gap-2 p-2 rounded-lg bg-slate-900/60 border border-slate-700/60 cursor-pointer hover:border-slate-600">
                    <input
                      type="checkbox"
                      checked={editEnableCustomerPriceChecker}
                      onChange={(e) => setEditEnableCustomerPriceChecker(e.target.checked)}
                      className="accent-amber-500 w-3.5 h-3.5"
                    />
                    <span className="font-bold text-amber-300">قارئ أسعار المواد للزبائن (QR وبحث الأسعار)</span>
                  {clockBtn('enableCustomerPriceChecker')}
                  </label>

                  <label className="flex items-center gap-2 p-2 rounded-lg bg-slate-900/60 border border-slate-700/60 cursor-pointer hover:border-slate-600">
                    <input
                      type="checkbox"
                      checked={editEnableTelegram}
                      onChange={(e) => setEditEnableTelegram(e.target.checked)}
                      className="accent-sky-500 w-3.5 h-3.5"
                    />
                    <span className="font-bold text-sky-300">بوت التليجرام (كل أنواع الإشعارات)</span>
                  {clockBtn('enableTelegram')}
                  </label>

                  <label className="flex items-center gap-2 p-2 rounded-lg bg-slate-900/60 border border-slate-700/60 cursor-pointer hover:border-slate-600">
                    <input
                      type="checkbox"
                      checked={editEnableModernDesign}
                      onChange={(e) => setEditEnableModernDesign(e.target.checked)}
                      className="accent-violet-500 w-3.5 h-3.5"
                    />
                    <span className="font-bold text-violet-300">الطباعة العصرية الملونة</span>
                  {clockBtn('enableModernDesign')}
                  </label>

                  <label className="flex items-center gap-2 p-2 rounded-lg bg-slate-900/60 border border-slate-700/60 cursor-pointer hover:border-slate-600">
                    <input
                      type="checkbox"
                      checked={editEnableWholesalePrice}
                      onChange={(e) => setEditEnableWholesalePrice(e.target.checked)}
                      className="accent-emerald-500 w-3.5 h-3.5"
                    />
                    <span className="font-bold text-emerald-300">سعر الجملة (وجملة الجملة)</span>
                  {clockBtn('enableWholesalePrice')}
                  </label>

                  <label className="flex items-center gap-2 p-2 rounded-lg bg-slate-900/60 border border-slate-700/60 cursor-pointer hover:border-slate-600">
                    <input
                      type="checkbox"
                      checked={editEnableSpecialPrice}
                      onChange={(e) => setEditEnableSpecialPrice(e.target.checked)}
                      className="accent-violet-500 w-3.5 h-3.5"
                    />
                    <span className="font-bold text-violet-300">السعر الخاص</span>
                  {clockBtn('enableSpecialPrice')}
                  </label>

                  <label className="flex items-center gap-2 p-2 rounded-lg bg-slate-900/60 border border-slate-700/60 cursor-pointer hover:border-slate-600">
                    <input
                      data-testid="admin-enable-accounting"
                      type="checkbox"
                      checked={editEnableAccounting}
                      onChange={(e) => setEditEnableAccounting(e.target.checked)}
                      className="accent-teal-500 w-3.5 h-3.5"
                    />
                    <span className="font-bold text-teal-300">خانة المحاسبة</span>
                  {clockBtn('enableAccounting')}
                  </label>

                  <label className="flex items-center gap-2 p-2 rounded-lg bg-slate-900/60 border border-slate-700/60 cursor-pointer hover:border-slate-600">
                    <input
                      data-testid="admin-enable-staff"
                      type="checkbox"
                      checked={editEnableStaff}
                      onChange={(e) => setEditEnableStaff(e.target.checked)}
                      className="accent-purple-500 w-3.5 h-3.5"
                    />
                    <span className="font-bold text-purple-300">الموظفون وحضورهم</span>
                  {clockBtn('enableStaff')}
                  </label>

                  <label className="flex items-center gap-2 p-2 rounded-lg bg-slate-900/60 border border-slate-700/60 cursor-pointer hover:border-slate-600">
                    <input
                      type="checkbox"
                      checked={editEnableSessions}
                      onChange={(e) => setEditEnableSessions(e.target.checked)}
                      className="accent-sky-500 w-3.5 h-3.5"
                    />
                    <span className="font-bold text-sky-300">الجلسات النشطة</span>
                    {clockBtn('enableSessions')}
                  </label>

                  <label className="flex items-center gap-2 p-2 rounded-lg bg-slate-900/60 border border-slate-700/60 cursor-pointer hover:border-slate-600">
                    <input
                      data-testid="admin-enable-checker-plus"
                      type="checkbox"
                      checked={editEnableCheckerPlus}
                      onChange={(e) => setEditEnableCheckerPlus(e.target.checked)}
                      className="accent-indigo-500 w-3.5 h-3.5"
                    />
                    <span className="font-bold text-indigo-300">قارئ الأسعار المتقدم (حجوزات وصور)</span>
                  {clockBtn('enableCheckerPlus')}
                  </label>

                  <div className="col-span-2 flex flex-wrap items-center gap-3 p-2 rounded-lg bg-slate-900/60 border border-violet-500/40">
                    <label className="flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={editAiEnabled}
                        onChange={(e) => setEditAiEnabled(e.target.checked)}
                        className="accent-violet-500 w-3.5 h-3.5"
                      />
                      <span className="font-bold text-violet-300">قراءة الصور بالذكاء الاصطناعي</span>
                    </label>
                    <label className="flex items-center gap-1.5 text-[11px] text-slate-300 font-bold">
                      الحد اليومي لهذا المتجر:
                      <input
                        type="number"
                        min="0"
                        value={editAiDaily}
                        onChange={(e) => setEditAiDaily(e.target.value)}
                        placeholder="الافتراضي"
                        className="w-20 bg-slate-800 border border-slate-700 rounded px-2 py-1 text-center text-white font-mono"
                      />
                    </label>
                  </div>
                </div>
              </div>

              {/* Registered devices + per-platform limits */}
              <div className="bg-slate-800/60 p-3 rounded-xl border border-sky-500/30 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-black text-sky-300">الأجهزة المسجلة وحدودها</span>
                  <span className="text-[11px] font-bold text-slate-300">
                    المجموع: {editingClient ? devicesOf(editingClient.uid).length : 0} جهاز
                  </span>
                </div>
                <p className="text-[10px] text-slate-400 leading-relaxed">
                  حدّد أقصى عدد أجهزة لكل نوع. اتركه فارغاً = بلا حد، و0 = ممنوع تماماً لهذا النوع. الحد يمنع تسجيل جهاز جديد فقط، ولا يُخرج الأجهزة المسجلة حالياً.
                </p>
                <div className="grid grid-cols-3 gap-2">
                  {DEVICE_PLATFORMS.map((p) => {
                    const used = editingClient ? countByPlatform(editingClient.uid, p) : 0;
                    return (
                      <label key={p} className="flex flex-col gap-1 p-2 rounded-lg bg-slate-900/60 border border-slate-700/60 text-[11px] font-bold text-slate-300">
                        <span>{PLATFORM_LABELS[p]}</span>
                        <input
                          type="number"
                          min="0"
                          max="999"
                          value={editDeviceLimits[p]}
                          onChange={(e) => setEditDeviceLimits((prev) => ({ ...prev, [p]: e.target.value }))}
                          placeholder="بلا حد"
                          className="w-full bg-slate-800 border border-slate-700 rounded px-2 py-1 text-center text-white font-mono"
                        />
                        <span className="text-[10px] font-normal text-slate-400">مسجل الآن: {used}</span>
                      </label>
                    );
                  })}
                </div>
                {editingClient && (sessionsByUid[editingClient.uid] || []).length > 0 && (
                  <div className="space-y-1 max-h-36 overflow-y-auto">
                    {(sessionsByUid[editingClient.uid] || [])
                      .slice()
                      .sort((a, b) => new Date(b.lastActive).getTime() - new Date(a.lastActive).getTime())
                      .map((d) => (
                        <div key={d.id} className="flex flex-wrap items-center justify-between gap-2 px-2 py-1 rounded-lg bg-slate-900/50 border border-slate-700/50 text-[11px]">
                          <span className="font-bold text-slate-200">{d.deviceName} · {PLATFORM_LABELS[platformOf(d)]} · <span className={supportsDelta(d) ? 'text-slate-400' : 'text-rose-400'}>{versionLabel(d)}{supportsDelta(d) ? '' : ' ⚠ لا يدعم التغييرات'}</span></span>
                          <span className={d.terminated ? 'text-amber-300' : isSessionOnline(d.lastActive) ? 'text-emerald-300' : 'text-slate-400'}>
                            {d.terminated ? 'أُنهيت — بانتظار خروج الجهاز' : isSessionOnline(d.lastActive) ? 'متصل الآن' : `آخر ظهور: ${formatLastSeen(d.lastActive)}`}
                          </span>
                        </div>
                      ))}
                  </div>
                )}
              </div>

              {/* Status Radio */}
              <div className="bg-slate-800/60 p-3 rounded-xl border border-slate-700/60 flex items-center justify-between">
                <span className="text-xs font-bold text-slate-300">حالة نشاط الحساب:</span>
                <div className="flex items-center gap-4">
                  <label className="flex items-center gap-1.5 text-xs text-emerald-400 font-bold cursor-pointer">
                    <input
                      type="radio"
                      name="accountStatus"
                      checked={editIsActive}
                      onChange={() => setEditIsActive(true)}
                      className="accent-emerald-500"
                    />
                    <span>نشط ومفعل</span>
                  </label>
                  <label className="flex items-center gap-1.5 text-xs text-rose-400 font-bold cursor-pointer">
                    <input
                      type="radio"
                      name="accountStatus"
                      checked={!editIsActive}
                      onChange={() => setEditIsActive(false)}
                      className="accent-rose-500"
                    />
                    <span>معطل وموقوف</span>
                  </label>
                </div>
              </div>

              <ShopCloudAdmin key={editingClient.uid} client={editingClient} onSaved={fetchClients} />
              <ShopCredsAdmin key={'c_' + editingClient.uid} uid={editingClient.uid} />
              {timerKey && (
                <div className="fixed inset-0 z-[80] flex items-center justify-center bg-black/60 p-4" dir="rtl" onClick={() => setTimerKey(null)}>
                  <div className="w-full max-w-sm bg-slate-900 border border-slate-700 rounded-2xl p-4 space-y-3" onClick={(e) => e.stopPropagation()}>
                    <div className="flex items-center gap-2 text-sm font-bold text-amber-300">
                      <Clock className="w-4 h-4" />
                      <span>مدة تفعيل: {TIMER_FEATURES.find((f) => f.key === timerKey)?.label}</span>
                    </div>
                    <div className="grid grid-cols-4 gap-1.5 text-[11px]">
                      <button type="button" onClick={() => applyPreset(1)} className="py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 font-bold">يوم</button>
                      <button type="button" onClick={() => applyPreset(2)} className="py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 font-bold">يومين</button>
                      <button type="button" onClick={() => applyPreset(365)} className="py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 font-bold">سنة</button>
                      <button type="button" onClick={() => applyPreset('life')} className="py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 font-bold">مدى الحياة</button>
                    </div>
                    <label className="block text-[11px] text-slate-400">من
                      <input type="datetime-local" value={tmFrom} onChange={(e) => setTmFrom(e.target.value)} className="w-full bg-slate-800 border border-slate-700 rounded-lg px-2 py-1.5 text-xs text-slate-100" />
                    </label>
                    <label className="block text-[11px] text-slate-400">إلى
                      <input type="datetime-local" value={tmTo} onChange={(e) => setTmTo(e.target.value)} className="w-full bg-slate-800 border border-slate-700 rounded-lg px-2 py-1.5 text-xs text-slate-100" />
                    </label>
                    <div className="text-[10px] text-slate-500">بلا تاريخ = مدى الحياة إلى حين الإيقاف. تُطبَّق المدة عند الضغط على «حفظ» في نافذة التعديل.</div>
                    <div className="flex justify-end gap-2">
                      <button type="button" onClick={() => setTimerKey(null)} className="px-3 py-1.5 rounded-lg bg-slate-800 text-slate-300 text-xs">إلغاء</button>
                      <button type="button" onClick={saveTimer} className="px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-500 text-white text-xs font-bold">تطبيق</button>
                    </div>
                  </div>
                </div>
              )}


              {/* Actions */}
              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-800">
                <button
                  type="button"
                  onClick={() => setEditingClient(null)}
                  className="px-4 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-bold transition cursor-pointer"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  disabled={isSavingEdit}
                  className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-xs font-bold transition flex items-center gap-1.5 cursor-pointer shadow-sm"
                >
                  {isSavingEdit ? (
                    <>
                      <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                      <span>جاري حفظ التعديلات...</span>
                    </>
                  ) : (
                    <>
                      <Save className="w-3.5 h-3.5" />
                      <span>حفظ التعديلات</span>
                    </>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

    </div>
  );
};

export default AdminPanel;
