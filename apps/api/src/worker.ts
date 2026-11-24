const intervalMs = 30_000;

console.log(
  JSON.stringify({
    level: "info",
    service: "worker",
    message: "Bootstrap worker skeleton started (waiting for QS-05)"
  })
);

const timer = setInterval(() => {
  console.log(
    JSON.stringify({
      level: "info",
      service: "worker",
      message: "Worker heartbeat ok"
    })
  );
}, intervalMs);

function shutdown(signal: string): void {
  console.log(
    JSON.stringify({
      level: "info",
      service: "worker",
      message: "Shutting down worker",
      signal
    })
  );
  clearInterval(timer);
  process.exit(0);
}

process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));
