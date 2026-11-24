import { app } from './app.js';
import { config } from './common/config.js';
import { documentWorker } from './modules/orders/document-worker.js';

const server = app.listen(config.port, () => {
  console.log(`[QuickShip API] Server running on http://localhost:${config.port} (env: ${config.nodeEnv})`);
  // Start background document polling worker
  documentWorker.start(5000);
});

// Graceful shutdown
const shutdown = (signal: string) => {
  console.log(`[QuickShip API] Received ${signal}. Shutting down gracefully...`);
  documentWorker.stop();
  server.close(() => {
    console.log('[QuickShip API] HTTP server closed.');
    process.exit(0);
  });
};

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
