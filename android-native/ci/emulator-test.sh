#!/usr/bin/env bash
# اختبار التطبيق الأصلي على محاكي أندرويد: تثبيت، تشغيل، لقطات شاشة، وفحص الأعطال.
# إن وُجد TEST_USER و TEST_PASS (أسرار المستودع) يسجّل الدخول ويتنقل بين الشاشات.
set -u
OUT=ci-out; mkdir -p "$OUT"
PKG=com.mufakir.nativeapp
UI="python3 android-native/ci/ui.py"
shot() { adb exec-out screencap -p > "$OUT/$1.png" || true; $UI texts > "$OUT/$1.txt" 2>/dev/null || true; echo "📸 $1: $(head -c 300 "$OUT/$1.txt")"; }
alive() { adb shell pidof $PKG >/dev/null 2>&1; }
fail=0
adb wait-for-device
adb shell settings put global window_animation_scale 0; adb shell settings put global transition_animation_scale 0; adb shell settings put global animator_duration_scale 0
adb install -r -g android-native/app/build/outputs/apk/debug/*.apk || { echo "❌ install failed"; exit 1; }
adb logcat -c
adb shell monkey -p $PKG -c android.intent.category.LAUNCHER 1 >/dev/null
sleep 8
shot 01-launch
alive || { echo "❌ crashed on launch"; fail=1; }

if [ -n "${TEST_USER:-}" ] && [ -n "${TEST_PASS:-}" ] && [ $fail -eq 0 ]; then
  $UI type 0 "$TEST_USER"; $UI type 1 "$TEST_PASS"
  adb shell input keyevent 111 # إخفاء لوحة المفاتيح
  $UI tap "دخول"; sleep 12
  shot 02-home
  for t in "البيع" "المخزن" "الديون" "المزيد"; do
    $UI tap "$t"; sleep 4; shot "03-tab-$t"
    alive || { echo "❌ crashed at tab $t"; fail=1; break; }
  done
  if [ $fail -eq 0 ]; then
    for s in "سجل القوائم" "الحجوزات" "المحاسبة" "المصاريف" "الأرباح" "الشفتات" "الموظفون" "المندوبون" "العروض" "الموردون" "النسخ الاحتياطي" "الإعدادات"; do
      $UI tap "المزيد"; sleep 2
      # التمرير لأسفل لإظهار الأقسام
      adb shell input swipe 540 1600 540 600 300; sleep 1
      $UI tap "$s" >/dev/null || { adb shell input swipe 540 1600 540 400 300; sleep 1; $UI tap "$s" >/dev/null; }
      sleep 5; shot "04-sec-$s"
      alive || { echo "❌ crashed at section $s"; fail=1; break; }
      adb shell input keyevent 4; sleep 1
    done
  fi
else
  echo "ℹ️ لا توجد بيانات دخول للاختبار (TEST_USER/TEST_PASS): اختُبر التشغيل وشاشة الدخول فقط"
  $UI type 0 "test"; $UI type 1 "wrong"; adb shell input keyevent 111; $UI tap "دخول"; sleep 8; shot 02-login-error
  alive || { echo "❌ crashed after login attempt"; fail=1; }
fi

adb logcat -d > "$OUT/logcat.txt"
if grep -q "FATAL EXCEPTION" "$OUT/logcat.txt"; then
  echo "❌ FATAL EXCEPTION:"; grep -A25 "FATAL EXCEPTION" "$OUT/logcat.txt" | head -60; fail=1
fi
[ $fail -eq 0 ] && echo "✅ لا أعطال" 
exit $fail
