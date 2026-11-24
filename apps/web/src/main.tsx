import React from "react";
import { createRoot } from "react-dom/client";

function App() {
  return (
    <main style={{ fontFamily: "system-ui, sans-serif", padding: "24px" }}>
      <h1>QuickShip</h1>
      <p>Bootstrap Web Skeleton (QS-01) — Đang chờ giao diện phân quyền ở QS-03.</p>
    </main>
  );
}

const rootEl = document.getElementById("root");
if (rootEl) {
  createRoot(rootEl).render(
    <React.StrictMode>
      <App />
    </React.StrictMode>
  );
}
