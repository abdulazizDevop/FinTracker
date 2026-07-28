import path from "path";
import { fileURLToPath } from "url";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { VitePWA } from "vite-plugin-pwa";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// `vite-plugin-singlefile` olib tashlandi: u hamma narsani bitta HTML ga
// inline qilardi (1.25 MB, brauzer keshi ishlamasdi) va Service Worker uchun
// joy qoldirmasdi. Endi oddiy build + PWA — jspdf/xlsx alohida chunk sifatida
// faqat kerak bo'lganda yuklanadi.
export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      // injectManifest — o'z Service Worker'imiz kerak, chunki generateSW
      // push hodisalarini qo'llab-quvvatlamaydi.
      strategies: "injectManifest",
      srcDir: "src",
      filename: "sw.ts",
      registerType: "autoUpdate",
      includeAssets: ["apple-touch-icon.png", "favicon-64.png"],
      manifest: {
        name: "Имран Окна",
        short_name: "Имран Окна",
        description: "Касса, склад, долги и аналитика",
        lang: "ru",
        start_url: "/",
        scope: "/",
        display: "standalone",
        orientation: "portrait",
        background_color: "#050510",
        theme_color: "#050510",
        icons: [
          { src: "pwa-192.png", sizes: "192x192", type: "image/png" },
          { src: "pwa-512.png", sizes: "512x512", type: "image/png" },
          {
            src: "pwa-maskable-512.png",
            sizes: "512x512",
            type: "image/png",
            purpose: "maskable",
          },
        ],
      },
      injectManifest: {
        globPatterns: ["**/*.{js,css,html,png,svg,woff2}"],
        maximumFileSizeToCacheInBytes: 4 * 1024 * 1024,
      },
      devOptions: {
        // Dev'da SW o'chirilgan — HMR bilan to'qnashadi.
        enabled: false,
      },
    }),
  ],
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "src"),
    },
  },
  build: {
    rollupOptions: {
      output: {
        // Vendor kutubxonalari alohida chunk'larga — ular kamdan-kam
        // o'zgaradi, shuning uchun ilova kodi yangilanganda brauzer
        // keshidan qayta ishlatiladi.
        manualChunks(id) {
          if (!id.includes("node_modules")) return;
          if (/[\\/]node_modules[\\/](react|react-dom|scheduler)[\\/]/.test(id)) {
            return "react";
          }
          if (/[\\/]node_modules[\\/](framer-motion|motion-dom|motion-utils)[\\/]/.test(id)) {
            return "motion";
          }
          if (/[\\/]node_modules[\\/]dexie/.test(id)) return "dexie";
          // jspdf / xlsx ataylab bu yerda emas — ular dinamik import orqali
          // o'z chunk'iga tushadi va faqat kerak bo'lganda yuklanadi.
        },
      },
    },
  },
});
