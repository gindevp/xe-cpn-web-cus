// @lovable.dev/vite-tanstack-config already includes the following — do NOT add them manually
// or the app will break with duplicate plugins:
//   - TanStack devtools (dev-only, first), tanstackStart, viteReact, tailwindcss, tsConfigPaths,
//     nitro (build-only using cloudflare as a default target), VITE_* env injection, @ path alias,
//     React/TanStack dedupe, error logger plugins, and sandbox detection (port/host/strictPort).
// You can pass additional config via defineConfig({ vite: { ... }, etc... }) if needed.
import { defineConfig } from "@lovable.dev/vite-tanstack-config";

export default defineConfig({
  tanstackStart: {
    // Redirect TanStack Start's bundled server entry to src/server.ts (our SSR error wrapper).
    // nitro/vite builds from this
    server: { entry: "server" },
  },
  // Vercel sets NITRO_PRESET=vercel in build env (see docs/DEPLOY_RAILWAY_VERCEL.md)
  nitro: {
    preset: process.env.NITRO_PRESET || undefined,
  },
  vite: {
    build: {
      // Tương thích iPhone/Safari từ iOS 14+ & Android WebView cũ (tránh ES2022 `static {}` làm chết JS trên iOS < 16.4)
      target: ["es2020", "safari14", "ios14", "chrome87", "firefox78"],
      cssTarget: ["safari14", "ios14", "chrome87", "firefox78"],
    },
    server: {
      host: true,
      port: 7182,
      strictPort: true,
    },
  },
});
