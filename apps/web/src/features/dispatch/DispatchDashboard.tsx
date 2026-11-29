import { SeascapeHeading } from "../../shared/SeascapeHeading";
import { useState } from "react";
import { type S } from "../../shared/api";
import {
  Badge,
  datetime,
  Link,
  money,
  Notice,
  statusLabels,
  Table,
  useCollection,
  useResource,
} from "../../shared/ui";

export function DispatchDashboard() {
  const [page, setPage] = useState(1),
    [status, setStatus] = useState("");
  const orders = useResource<S["Order"][]>(
    "/orders?page=" +
      page +
      "&pageSize=10" +
      (status ? "&status=" + status : ""),
    true,
  );
  const drivers = useCollection<S["User"]>("/drivers");
  const incidents = useCollection<S["Incident"]>("/incidents");
  const driverMap = new Map(
    (drivers.value?.data || []).map((d) => [d.id, d.displayName]),
  );
  const openIncidentCount = (incidents.value?.data || []).filter(
    (inc) => inc.status === "OPEN",
  ).length;
  const meta = orders.value?.meta;

  return (
    <>
      <nav className="subnav" aria-label="Điều hướng điều phối">
        <Link href="/dispatch" aria-current="page">
          Danh sách vận đơn
        </Link>
        <Link href="/dispatch/handovers">
          Sự cố &amp; Bàn giao
          {openIncidentCount > 0 ? ` (${openIncidentCount} sự cố mở)` : ""}
        </Link>
      </nav>
      <SeascapeHeading scene="harbor" title="Điều phối giao hàng" />
      <section className="order-register">
        <label>
          Lọc trạng thái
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
        {incidents.error && <Notice message={incidents.error} retry={incidents.refresh} />}
        {orders.error && (
          <Notice message={orders.error} retry={orders.refresh} />
        )}
        {drivers.error && (
          <Notice message={drivers.error} retry={drivers.refresh} />
        )}
        {orders.value ? (
          orders.value.data.length ? (
            <Table
              headers={[
                "Vận đơn",
                "Người nhận",
                "Tài xế phụ trách",
                "Phí giao",
                "Trạng thái",
              ]}
            >
              {orders.value.data.map((order) => (
                <tr key={order.id}>
                  <td>
                    <Link href={"/dispatch/orders/" + order.id}>
                      {order.trackingCode}
                    </Link>
                    <small>{datetime(order.createdAt)}</small>
                  </td>
                  <td>
                    {order.recipientName}
                    <small>{order.deliveryAddress}</small>
                  </td>
                  <td>
                    {order.currentDriverId
                      ? driverMap.get(order.currentDriverId) ||
                        order.currentDriverId.slice(0, 8)
                      : "Chưa phân công"}
                  </td>
                  <td>{money(order.feeVnd)}</td>
                  <td>
                    <Badge status={order.status} />
                  </td>
                </tr>
              ))}
            </Table>
          ) : (
            <p>Không có vận đơn phù hợp bộ lọc.</p>
          )
        ) : (
          !orders.error && <p>Đang tải danh sách vận đơn…</p>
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
