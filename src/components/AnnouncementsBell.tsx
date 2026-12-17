import React, { useState } from 'react';
import { createPortal } from 'react-dom';
import { Bell, X } from 'lucide-react';
import { useAnnouncements, markAllAnnouncementsSeen } from '../utils/announcements';

const fmt = (iso: string) => { try { return new Date(iso).toLocaleDateString('ar-IQ', { year: 'numeric', month: 'short', day: 'numeric' }); } catch { return ''; } };

export const AnnouncementsBell: React.FC = () => {
  const { list, unread, refresh } = useAnnouncements();
  const [open, setOpen] = useState(false);
  const toggle = () => { const next = !open; setOpen(next); if (next) { refresh(); markAllAnnouncementsSeen(); } };
  return (
    <>
      <button type="button" onClick={toggle} title="الإشعارات" className="relative p-1 hover:bg-slate-700 text-slate-300 hover:text-amber-300 rounded transition cursor-pointer">
        <Bell className="w-3.5 h-3.5" />
        {unread > 0 && <span className="absolute -top-1 -right-1 min-w-[14px] h-[14px] px-0.5 rounded-full bg-rose-500 text-white text-[9px] font-black flex items-center justify-center leading-none">{unread > 9 ? '9+' : unread}</span>}
      </button>
      {open && createPortal(
        <div className="fixed inset-0 z-[9999] bg-black/50 flex items-start justify-center pt-16 px-4" onClick={() => setOpen(false)} dir="rtl">
          <div className="w-full max-w-md max-h-[75vh] bg-slate-900 border border-slate-700 rounded-2xl shadow-2xl flex flex-col overflow-hidden" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between px-4 py-3 border-b border-slate-800">
              <div className="flex items-center gap-2 font-black text-slate-100 text-sm"><Bell className="w-4 h-4 text-amber-400" /> الإشعارات</div>
              <button type="button" onClick={() => setOpen(false)} className="p-1 text-slate-400 hover:text-white cursor-pointer"><X className="w-4 h-4" /></button>
            </div>
            <div className="overflow-y-auto p-3 space-y-2">
              {list.length === 0 && <div className="text-center text-slate-400 text-sm py-8">لا توجد إشعارات حالياً</div>}
              {list.map((a) => (
                <div key={a.id} className="bg-slate-800/70 border border-slate-700 rounded-xl p-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="font-bold text-slate-100 text-sm">{a.title}</div>
                    <div className="text-[10px] text-slate-500 whitespace-nowrap">{fmt(a.at)}</div>
                  </div>
                  {a.body && <div className="text-slate-300 text-xs mt-1 whitespace-pre-wrap leading-relaxed">{a.body}</div>}
                </div>
              ))}
            </div>
          </div>
        </div>, document.body)}
    </>
  );
};
export default AnnouncementsBell;
