export function DriverAvailabilityToggle({
  ready,
  busy = false,
  onToggle,
}: {
  ready: boolean;
  busy?: boolean;
  onToggle: () => void;
}) {
  return (
    <button
      type="button"
      className="driver-status-pill"
      data-ready={ready}
      aria-pressed={ready}
      disabled={busy}
      title={
        ready
          ? "Đang sẵn sàng nhận đơn (nhấn để tạm ngưng nhận đơn mới)"
          : "Đang tạm ngưng nhận đơn (nhấn để bật sẵn sàng nhận đơn)"
      }
      onClick={onToggle}
    >
      <span className="status-dot" aria-hidden="true" />
      {ready ? "Sẵn sàng nhận đơn" : "Tạm ngưng nhận đơn"}
    </button>
  );
}
