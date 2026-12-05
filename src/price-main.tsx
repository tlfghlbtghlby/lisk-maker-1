// (السيرفر يحقن window.__LAN_PRICE__ وكتالوج المواد في الصفحة قبل تحميل هذا الملف)
// نقطة دخول خفيفة لصفحة «فاحص أسعار الزبائن» على الشبكة المحلية: لا تحمّل البرنامج ولا Supabase ولا الخطوط الخارجية.
import { createRoot } from 'react-dom/client';
import { CustomerPriceChecker } from './components/CustomerPriceChecker';
import './price.css';

createRoot(document.getElementById('root')!).render(
  <div className="relative min-h-screen">
    <CustomerPriceChecker storeId="store_lan" />
  </div>
);
