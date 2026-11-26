export function DriverAvailabilityToggle({
  ready,
  onToggle,
}: {
  ready: boolean;
  onToggle: () => void;
}) {
  return (
    <button
      type="button"
      className="driver-status-pill"
      data-ready={ready}
      aria-pressed={ready}
      title={
        ready
          ? "Đang sẵn sàng nhận đơn (nhấn để tạm ngưng trên phiên hiện tại)"
          : "Đang tạm ngưng nhận đơn (nhấn để bật lại sẵn sàng)"
      }
      onClick={onToggle}
    >
      <span className="status-dot" aria-hidden="true" />
      {ready ? "Sẵn sàng nhận đơn" : "Tạm ngưng nhận đơn"}
    </button>
  );
}
