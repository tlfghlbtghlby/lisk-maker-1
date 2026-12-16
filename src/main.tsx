import { installIntlCache } from './utils/intlCache';
installIntlCache();
import {createRoot} from 'react-dom/client';
import CustomerDisplay from './components/CustomerDisplay';
import { isCustomerDisplayRoute } from './utils/customerDisplay';
import App from './App.tsx';
import './index.css';
import './android-native.css';
import { setupNativeApp } from './utils/nativeSetup';
import { installNativeDialogFix } from './utils/nativeDialogFix';
import { installNumpadFix } from './utils/numpadFix';
import { installModalKeyGuard } from './utils/modalKeyGuard';
import { installThemeCustom } from './utils/themeCustom';
import { installAutoContrast } from './utils/autoContrast';
import { installModernMode } from './utils/modernMode';
import { installUiScale } from './utils/uiScale';
import { installPosSizes } from './utils/posSizes';
import { installTableResize } from './utils/tableResize';
import { installPremiumButtons } from './utils/premiumButtons';
import { installDeskMode } from './utils/uiMode';
import { installCloudUsage } from './utils/cloudUsage';
import './desk.css';
import './cash.css';
import { installModalScroll, installPopupClamp } from './utils/modalScroll';
import './modern.css';

// تهيئة تطبيق الأندرويد (شريط الحالة...) ولا أثر لها خارجه
void setupNativeApp();
installNativeDialogFix();
installNumpadFix();
installModalKeyGuard();
installThemeCustom();
installAutoContrast();
installModernMode();
installDeskMode();
installCloudUsage();
installUiScale();
installPosSizes();
installTableResize();
installPremiumButtons();
installModalScroll();
installPopupClamp();

// الشاشة الثانية للزبون: صفحة خفيفة مستقلة بلا حسابات ولا بيانات المتجر
createRoot(document.getElementById('root')!).render(isCustomerDisplayRoute() ? <CustomerDisplay /> : <App />);
