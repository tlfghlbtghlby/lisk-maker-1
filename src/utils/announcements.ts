import { useEffect, useSyncExternalStore } from 'react';
import { supabase } from '../supabase';

export interface Announcement { id: string; title: string; body?: string; at: string; }

const SEEN_KEY = 'mufakir_seen_announcements_v1';
const MIN_GAP_MS = 60 * 1000;
let lastFetch = 0;
let items: Announcement[] = [];
let seen: string[] = (() => { try { return JSON.parse(localStorage.getItem(SEEN_KEY) || '[]'); } catch { return []; } })();
let loadedOnce = false;
const ls = new Set<() => void>();
const emit = () => ls.forEach((l) => l());

function systemNotify(a: Announcement) {
  try {
    if (typeof Notification === 'undefined') return;
    const fire = () => { try { new Notification(a.title, { body: a.body || '', silent: false }); } catch { /* */ } };
    if (Notification.permission === 'granted') fire();
    else if (Notification.permission !== 'denied') Notification.requestPermission().then((p) => { if (p === 'granted') fire(); }).catch(() => {});
  } catch { /* */ }
}

/** قراءة فقط من السحابة؛ أي فشل = صمت. إشعار النظام يظهر فقط لما وصل بعد الفتح الأول وكان حديثاً (آخر يومين) */
export async function fetchAnnouncements(): Promise<void> {
  // لا استعلام دوري: مرة عند فتح البرنامج ومرة عند فتح الجرس، وبفاصل دقيقة على الأقل
  if (Date.now() - lastFetch < MIN_GAP_MS) return;
  lastFetch = Date.now();
  try {
    const { data, error } = await supabase.from('system_settings').select('announcements').eq('id', 'global_config').maybeSingle();
    if (error || !data) return;
    const raw = (data as any).announcements;
    const list: Announcement[] = (Array.isArray(raw) ? raw : [])
      .filter((x: any) => x && typeof x.id === 'string' && typeof x.title === 'string')
      .map((x: any) => ({ id: x.id, title: String(x.title).slice(0, 80), body: x.body ? String(x.body).slice(0, 600) : '', at: String(x.at || '') }))
      .sort((a, b) => b.at.localeCompare(a.at));
    const known = new Set(items.map((i) => i.id));
    const fresh = list.filter((a) => !known.has(a.id) && !seen.includes(a.id));
    items = list;
    if (loadedOnce) {
      const recent = Date.now() - 2 * 86400000;
      fresh.filter((a) => (Date.parse(a.at) || 0) > recent).slice(0, 3).forEach(systemNotify);
    }
    loadedOnce = true;
    emit();
  } catch { /* offline */ }
}

export function markAllAnnouncementsSeen() {
  const ids = items.map((i) => i.id);
  if (ids.every((i) => seen.includes(i))) return;
  seen = Array.from(new Set([...seen, ...ids])).slice(-100);
  try { localStorage.setItem(SEEN_KEY, JSON.stringify(seen)); } catch { /* */ }
  emit();
}

const sub = (l: () => void) => { ls.add(l); return () => { ls.delete(l); }; };
export function useAnnouncements() {
  const list = useSyncExternalStore(sub, () => items, () => items);
  const seenNow = useSyncExternalStore(sub, () => seen, () => seen);
  useEffect(() => {
    fetchAnnouncements();
  }, []);
  const unread = list.filter((a) => !seenNow.includes(a.id)).length;
  return { list, unread, refresh: fetchAnnouncements };
}
