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
      title="Ghi chú cá nhân trong phiên này. Điều phối vẫn có thể phân công đơn."
      onClick={onToggle}
    >
      <span className="status-dot" aria-hidden="true" />
      {ready ? "Sẵn sàng nhận đơn" : "Tạm ngưng nhận đơn"} · Cá nhân
    </button>
  );
}
