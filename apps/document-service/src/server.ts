import { createDocumentApp } from "./app.js";

const port = Number(process.env.PORT ?? 4000);
const app = createDocumentApp();

const server = app.listen(port, "0.0.0.0", () => {
  console.log(
    JSON.stringify({
      level: "info",
      service: "document-service",
      message: "Document service listening",
      port
    })
  );
});

function shutdown(signal: string): void {
  console.log(
    JSON.stringify({
      level: "info",
      service: "document-service",
      message: "Shutting down document service",
      signal
    })
  );
  server.close(() => {
    process.exit(0);
  });
}

process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));
