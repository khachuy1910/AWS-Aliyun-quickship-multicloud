import { useState } from "react";
import { api, type S } from "../../shared/api";
import {
  datetime,
  Link,
  Notice,
  useAction,
  useResource,
} from "../../shared/ui";

export const incidentStatusLabels: Record<S["Incident"]["status"], string> = {
  OPEN: "Đang mở",
  RESOLVED: "Đã xử lý",
};

export function DriverIncidentSection({
  order,
  userId,
  onChanged,
}: {
  order: S["Order"];
  userId: string;
  onChanged: () => void;
}) {
  const handovers = useResource<S["Handover"][]>(
    "/handovers?page=1&pageSize=50",
    true,
  );
  const [openForm, setOpenForm] = useState(false),
    [reason, setReason] = useState(""),
    [reported, setReported] = useState<S["Incident"] | null>(null);
  const action = useAction();

  if (order.currentDriverId !== userId) return null;

  const activeHandover = (handovers.value?.data || []).find(
    (h) => h.orderId === order.id && h.status === "PENDING",
  );

  return (
    <section>
      <h2>Sự cố trên đường &amp; Bàn giao</h2>
      {handovers.error && (
        <Notice message={handovers.error} retry={handovers.refresh} />
      )}
      {activeHandover ? (
        <div className="status-note" role="status">
          <strong>Đang chờ bàn giao đơn hàng</strong> · Hết hạn lúc{" "}
          {datetime(activeHandover.expiresAt)}.
          <p>
            Điều phối viên đã khởi tạo bàn giao sang tài xế mới. Vui lòng nhận mã
            6 chữ số từ điều phối viên và cung cấp cho tài xế nhận khi bàn giao
            kiện hàng thực tế.
          </p>
          <Link href="/driver/handovers">Xem chi tiết bàn giao →</Link>
        </div>
      ) : reported ? (
        <div className="status-note" role="status">
          <strong>Đã báo sự cố ({incidentStatusLabels[reported.status]})</strong>{" "}
          · {datetime(reported.createdAt)}
          <p>Lý do: {reported.reason}</p>
          <small>
            Đang chờ điều phối viên chọn tài xế nhận và cấp mã bàn giao 6 số.
          </small>
        </div>
      ) : openForm ? (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const trimmed = reason.trim();
            if (!trimmed) return;
            void action.run(
              "incident:" + order.id + ":" + trimmed,
              async (key) => {
                const res = await api<S["Incident"]>(
                  "/orders/" + encodeURIComponent(order.id) + "/incidents",
                  {
                    body: { reason: trimmed },
                    key,
                  },
                );
                setReported(res.data);
                setOpenForm(false);
                setReason("");
                handovers.refresh();
                onChanged();
              },
              () => {
                handovers.refresh();
                onChanged();
              },
            );
          }}
        >
          <label>
            Mô tả sự cố (ví dụ: hỏng xe, không thể tiếp tục hành trình)
            <textarea
              required
              maxLength={500}
              rows={2}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            />
          </label>
          <div className="actions">
            <button
              type="button"
              disabled={action.busy}
              onClick={() => setOpenForm(false)}
            >
              Đóng
            </button>
            <button
              className="danger"
              disabled={action.busy || !reason.trim()}
            >
              {action.busy ? "Đang gửi báo cáo…" : "Gửi báo cáo sự cố"}
            </button>
          </div>
          {action.error && <Notice message={action.error} />}
        </form>
      ) : (
        <button type="button" onClick={() => setOpenForm(true)}>
          Báo sự cố hỏng xe
        </button>
      )}
    </section>
  );
}
