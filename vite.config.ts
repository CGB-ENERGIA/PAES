import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";
import { svelte } from "@sveltejs/vite-plugin-svelte";

export default defineConfig({
  plugins: [svelte()],
  resolve: {
    // O jsPDF só usa estes três para converter HTML e SVG, o que o PAES não faz. Sem eles o app de campo guarda menos no
    // celular.
    alias: Object.fromEntries(
      ["html2canvas", "dompurify", "canvg"].map((nome) => [nome, fileURLToPath(new URL("src/lib/vazio.ts", import.meta.url))]),
    ),
  },
  server: {
    proxy: {
      "/api": "http://localhost:3000",
    },
  },
  build: {
    // Duas entradas: o sistema administrativo (/) e o app de campo (/campo/), cada um com seu PWA.
    rollupOptions: {
      input: {
        main: fileURLToPath(new URL("index.html", import.meta.url)),
        campo: fileURLToPath(new URL("campo/index.html", import.meta.url)),
      },
    },
  },
});
