import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import {defineConfig} from 'vite';

export default defineConfig(() => {
  return {
    // عند النشر على GitHub Pages يمرر سير العمل BASE_URL (مثل /lisk-maker-1/)، وبخلاف ذلك تبقى المسارات نسبية لـ Electron
    base: process.env.BASE_URL || './',
    plugins: [react(), tailwindcss()],
    build: {
      rollupOptions: {
        // صفحتان: البرنامج الكامل، وفاحص الأسعار الخفيف الذي يقدّمه الكمبيوتر للزبائن على الشبكة المحلية
        input: { main: path.resolve(import.meta.dirname, 'index.html'), price: path.resolve(import.meta.dirname, 'price.html') },
      },
    },
    resolve: {
      alias: {
        '@': path.resolve(import.meta.dirname, '.'),
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
