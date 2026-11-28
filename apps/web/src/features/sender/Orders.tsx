import { SeascapeHeading } from "../../shared/SeascapeHeading";
import { useState } from "react";
import type { S } from "../../shared/api";
import { Badge, datetime, Link, money, Notice, statusLabels, Table, useResource } from "../../shared/ui";

const shortcuts = [
  ["", "Tất cả"], ["PENDING", "Chờ phân công"], ["IN_TRANSIT", "Đang giao"], ["DELIVERY_FAILED", "Cần xử lý"],
] as const;

export function Orders() {
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState("");
  const [input, setInput] = useState("");
  const [query, setQuery] = useState("");
  const params = new URLSearchParams({ page: String(page), pageSize: "10" });
  if (status) params.set("status", status);
  if (query) params.set("q", query);
  const result = useResource<S["Order"][]>("/orders?" + params, true);
  const meta = result.value?.meta;
  const orders = result.value?.data;

  function filter(value: string) {
    setStatus(value);
    setPage(1);
  }
  return <>
    <SeascapeHeading scene="swell" title="Không gian người gửi">
      <Link className="button primary" href="/sender/new">+ Tạo đơn hàng</Link>
    </SeascapeHeading>
    <section className="sheet order-register">
      <div className="section-head"><h2>Đơn của tôi</h2>{meta && <small>{meta.total} đơn</small>}</div>
      <div className="queue-tabs" aria-label="Lọc nhanh">
        {shortcuts.map(([value, label]) => <button key={value} aria-pressed={status === value} onClick={() => filter(value)}>{label}</button>)}
      </div>
      <div className="order-tools">
        <form className="lookup-form" role="search" onSubmit={e => {
          e.preventDefault(); setQuery(input.trim()); setPage(1);
        }}>
          <label>Tìm đơn hàng<input type="search" placeholder="Mã vận đơn hoặc tên người nhận" maxLength={100} value={input}
            onChange={e => { setInput(e.target.value); if (!e.target.value) { setQuery(""); setPage(1); } }} /></label>
          <button>Tìm</button>
        </form>
        <label>Trạng thái<select value={status} onChange={e => filter(e.target.value)}>
          <option value="">Tất cả trạng thái</option>
          {Object.entries(statusLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select></label>
      </div>
      {result.error && <Notice message={result.error} retry={result.refresh} />}
      {orders?.length ? <Table headers={["Vận đơn", "Người nhận", "Phí giao", "Trạng thái"]}>
        {orders.map(order => <tr key={order.id}>
          <td><Link href={"/sender/orders/" + order.id}>{order.trackingCode}</Link><small>{datetime(order.createdAt)}</small></td>
          <td>{order.recipientName}</td><td>{money(order.feeVnd)}</td><td><Badge status={order.status} /></td>
        </tr>)}
      </Table> : orders ? <div className="empty-orders">
        <h3>{status || query ? "Không tìm thấy đơn phù hợp" : "Bạn chưa có đơn hàng"}</h3>
        {status || query ? <button onClick={() => { setInput(""); setQuery(""); filter(""); }}>Xóa bộ lọc</button>
          : <Link className="button primary" href="/sender/new">Tạo đơn đầu tiên</Link>}
      </div> : !result.error && <p role="status">Đang tải đơn hàng…</p>}
      {meta && meta.total > meta.pageSize && <div className="pager">
        <button disabled={page === 1} onClick={() => setPage(page - 1)}>Trước</button>
        <span>Trang {page} / {Math.ceil(meta.total / meta.pageSize)}</span>
        <button disabled={page * meta.pageSize >= meta.total} onClick={() => setPage(page + 1)}>Sau</button>
      </div>}
    </section>
  </>;
}
