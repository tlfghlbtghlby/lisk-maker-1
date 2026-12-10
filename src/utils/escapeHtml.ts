/**
 * تعقيم النص قبل وضعه داخل HTML (قوالب الطباعة وPDF وصفحات العرض).
 * يحوّل الرموز التي يفسّرها المتصفح كوسوم إلى نص عادي، فيظهر الاسم كما كُتب ولا يُنفَّذ.
 * استعملها لكل نص مصدره المستخدم أو الكتالوج (أسماء مواد/زبائن/محل/ملاحظات).
 */
export function escapeHtml(v: unknown): string {
  return String(v ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** لوضع JSON داخل <script>: يمنع إغلاق الوسم أو بدء تعليق HTML من داخل النص */
export function jsonForScript(v: unknown): string {
  return JSON.stringify(v)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(new RegExp(String.fromCharCode(0x2028), 'g'), '\\u2028')
    .replace(new RegExp(String.fromCharCode(0x2029), 'g'), '\\u2029');
}
