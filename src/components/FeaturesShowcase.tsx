import React from 'react';

const FEATURES: { icon: string; title: string; text: string }[] = [
  { icon: '📱', title: 'هاتفك قارئ باركود', text: 'الكاشير يمسح بكاميرا الهاتف بدل شراء جهاز قارئ.' },
  { icon: '🔗', title: 'رابط أسعار باسم متجرك', text: 'زبونك يقارن الأسعار ويحجز من رابط خاص بمتجرك، حتى لو انقطع الإنترنت.' },
  { icon: '💬', title: 'واتساب وتليجرام تلقائيًا', text: 'تذكير الديون وإشعارات المبيعات تُرسل لوحدها بلا نسخ ولصق.' },
  { icon: '🌐', title: 'ويندوز + هاتف + ويب', text: 'نفس البيانات على كل أجهزتك وتتزامن فورًا، وتعمل داخل المحل بلا إنترنت.' },
  { icon: '📥', title: 'استيراد ذكي من Excel', text: 'مواد وزبائن من ملفاتك القديمة بترتيب تلقائي وتجنب التكرار.' },
  { icon: '🧾', title: 'قائمة مطبوعة بأعمدة الكرتون والقطعة', text: 'تعبئة الكرتون واسترجاع جزئي بالكرتون أو القطعة بدقة.' },
];

export const FeaturesShowcase: React.FC = () => (
  <div className="bg-[#0b1728] border border-slate-800 rounded-2xl p-5 shadow-xl mb-6" dir="rtl" data-testid="features-showcase">
    <h3 className="text-base font-bold text-white mb-3 flex items-center gap-2">
      <span className="p-1.5 bg-emerald-500/10 text-emerald-400 rounded-lg text-sm">⭐</span>
      <span>ما يميّز برنامجك</span>
    </h3>
    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
      {FEATURES.map(f => (
        <div key={f.title} className="bg-slate-900/60 border border-slate-800 rounded-xl p-3">
          <div className="text-sm font-black text-white mb-1"><span className="ml-1.5">{f.icon}</span>{f.title}</div>
          <div className="text-[11px] leading-5 text-slate-400">{f.text}</div>
        </div>
      ))}
    </div>
  </div>
);

export default FeaturesShowcase;
