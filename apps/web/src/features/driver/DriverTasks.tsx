import { SeascapeHeading } from "../../shared/SeascapeHeading";
import { useState } from "react";
import { type S } from "../../shared/api";
import {
  Badge,
  datetime,
  Link,
  Notice,
  statusLabels,
  Table,
  useResource,
} from "../../shared/ui";
import { DriverHandoverAlert } from "../handovers/Handovers";

export function DriverTasks({
  userId,
  ready = true,
}: {
  userId: string;
  ready?: boolean;
}) {
  const [page, setPage] = useState(1),
    [status, setStatus] = useState("");
  const result = useResource<S["Order"][]>(
    "/orders?page=" +
      page +
      "&pageSize=10" +
      (status ? "&status=" + status : ""),
    true,
  );
  const meta = result.value?.meta;

  return (
    <>
      <nav className="subnav" aria-label="Điều hướng tài xế">
        <Link href="/driver" aria-current="page">
          Nhiệm vụ của tôi
        </Link>
        <Link href="/driver/handovers">Bàn giao đơn hàng</Link>
      </nav>
      <SeascapeHeading scene="swell" title="Nhiệm vụ tài xế" />
      {!ready && (
        <p className="status-note" role="status">
          Bạn đang ở trạng thái <strong>Tạm ngưng nhận đơn</strong> trên phiên
          làm việc này. Các đơn đã nhận vẫn cần xử lý bình thường. (Đồng bộ
          trạng thái rảnh/bận lên máy chủ cho Điều phối thuộc phạm vi mở rộng
          hợp đồng M2).
        </p>
      )}
      <DriverHandoverAlert userId={userId} />
      <section className="order-register">
        <label>
          Trạng thái
          <select
            value={status}
            onChange={(e) => {
              setStatus(e.target.value);
              setPage(1);
            }}
          >
            <option value="">Tất cả trạng thái</option>
            {Object.entries(statusLabels).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
        </label>
        {result.error && (
          <Notice message={result.error} retry={result.refresh} />
        )}
        {result.value ? (
          result.value.data.length ? (
            <Table headers={["Vận đơn", "Người nhận", "Trạng thái"]}>
              {result.value.data.map((order) => (
                <tr key={order.id}>
                  <td>
                    <Link href={"/driver/orders/" + order.id}>
                      {order.trackingCode}
                    </Link>
                    <small>{datetime(order.createdAt)}</small>
                  </td>
                  <td>
                    {order.recipientName}
                    <small>{order.deliveryAddress}</small>
                  </td>
                  <td>
                    <Badge status={order.status} />
                  </td>
                </tr>
              ))}
            </Table>
          ) : (
            <p>Hiện chưa có nhiệm vụ giao hàng nào phù hợp.</p>
          )
        ) : (
          !result.error && <p>Đang tải nhiệm vụ…</p>
        )}
        {meta && (
          <div className="pager">
            <button disabled={page === 1} onClick={() => setPage((p) => p - 1)}>
              Trước
            </button>
            <span>
              Trang {page} /{" "}
              {Math.max(1, Math.ceil(meta.total / meta.pageSize))}
            </span>
            <button
              disabled={page * meta.pageSize >= meta.total}
              onClick={() => setPage((p) => p + 1)}
            >
              Sau
            </button>
          </div>
        )}
      </section>
    </>
  );
}
