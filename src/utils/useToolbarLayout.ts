import { useRef, useState } from 'react';
import type React from 'react';

/** ترتيب وإخفاء أزرار شريط ما: يُحفظ على هذا الجهاز فقط (localStorage) ولا يُرفع لأي حساب. */
export function useToolbarLayout(storageKey: string, ids: string[]) {
  const read = (): { order: string[]; hidden: string[] } => {
    try {
      const j = JSON.parse(localStorage.getItem(storageKey) || 'null');
      if (j && Array.isArray(j.order)) {
        return {
          order: [...j.order.filter((x: string) => ids.includes(x)), ...ids.filter((x) => !j.order.includes(x))],
          hidden: Array.isArray(j.hidden) ? j.hidden.filter((x: string) => ids.includes(x)) : [],
        };
      }
    } catch { /* ignore */ }
    return { order: ids, hidden: [] };
  };
  const [st, setSt] = useState(read);
  const [edit, setEdit] = useState(false);
  const dragRef = useRef<string | null>(null);
  const save = (s: { order: string[]; hidden: string[] }) => { setSt(s); try { localStorage.setItem(storageKey, JSON.stringify(s)); } catch { /* ignore */ } };
  const isHidden = (id: string) => st.hidden.includes(id);
  const toggleHide = (id: string) => save({ ...st, hidden: isHidden(id) ? st.hidden.filter((x) => x !== id) : [...st.hidden, id] });
  const reset = () => save({ order: ids, hidden: [] });
  /** خصائص تُوضَع على غلاف كل زر: الترتيب والسحب. */
  const props = (id: string) => ({
    style: { order: st.order.indexOf(id), ...(edit ? { outline: '2px dashed #f59e0b', outlineOffset: 2, cursor: 'grab', opacity: isHidden(id) ? 0.4 : 1 } : {}) } as React.CSSProperties,
    draggable: edit,
    'data-tb': id,
    onDragStart: (e: React.DragEvent) => { if (!edit) return; dragRef.current = id; try { e.dataTransfer.setData('text/plain', id); e.dataTransfer.effectAllowed = 'move'; } catch { /* ignore */ } },
    onDragOver: (e: React.DragEvent) => { if (edit) e.preventDefault(); },
    onDrop: (e: React.DragEvent) => {
      if (!edit) return;
      e.preventDefault();
      const from = dragRef.current; dragRef.current = null;
      if (!from || from === id) return;
      const a = st.order.filter((x) => x !== from);
      a.splice(a.indexOf(id) + (st.order.indexOf(from) < st.order.indexOf(id) ? 1 : 0), 0, from);
      save({ ...st, order: a });
    },
  });
  /** هل يُعرض الزر؟ المخفي يظهر باهتًا أثناء التعديل فقط. */
  const show = (id: string) => edit || !isHidden(id);
  return { order: st.order, hidden: st.hidden, edit, setEdit, props, show, isHidden, toggleHide, reset };
}
