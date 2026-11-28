import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { senderFixture } from "./dev/sender-fixture";
import { opsFixture } from "./dev/ops-fixture";

const apiProxyTarget = process.env.API_PROXY_TARGET || "http://localhost:3000";

export default defineConfig(({ command, mode }) => ({
  plugins: [
    react(),
    {
      name: "quickship-landing",
      configureServer(server) {
        server.middlewares.use((req, _res, next) => {
          if (req.url?.split("?")[0] === "/") req.url = "/landing.html";
          next();
        });
      },
    },
    ...(command === "serve" && mode === "mock"
      ? [
          process.env.MOCK_FIXTURE === "sender"
            ? senderFixture()
            : opsFixture(),
        ]
      : []),
  ],
  server: {
    host: mode === "mock" ? "127.0.0.1" : "0.0.0.0",
    port: 5173,
    proxy: {
      "/api": {
        target: apiProxyTarget,
        changeOrigin: true,
      },
      "/health": {
        target: apiProxyTarget,
        changeOrigin: true,
      },
    },
  },
}));
