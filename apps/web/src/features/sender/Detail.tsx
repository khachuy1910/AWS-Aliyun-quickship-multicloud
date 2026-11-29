import { SeascapeHeading } from "../../shared/SeascapeHeading";
import { useEffect, useState } from "react";
import { api, download, errorText, proofImage, type S } from "../../shared/api";
import {
  Badge,
  datetime,
  Link,
  money,
  Notice,
  Timeline,
  useAction,
  useResource,
} from "../../shared/ui";

function DocumentBox({ path }: { path: string }) {
  const job = useResource<S["DocumentJob"]>(path, true),
    action = useAction();
  const status = job.value?.data.status;
  return (
    <section id="phieu-gui">
      <h2>Phiếu gửi hàng</h2>
      {job.error && <Notice message={job.error} retry={job.refresh} />}
      {status === "READY" ? (
        <button
          disabled={action.busy}
          onClick={() =>
            void action.run("download", async () =>
              download((await api<S["Download"]>(path + "/download")).data),
            )
          }
        >
          Tải phiếu PDF
        </button>
      ) : status === "FAILED" ? (
        <>
          <p>{job.value?.data.lastErrorCode === "DOCUMENT_REQUEST_INVALID"
              ? "Dịch vụ tạo phiếu từ chối dữ liệu. Vui lòng báo điều phối viên kiểm tra cấu hình phiếu."
              : "Chưa tạo được phiếu."}</p>
          <button
            disabled={action.busy}
            onClick={() =>
              void action.run(
                "retry",
                async (key) => {
                  await api(path + "/retry", {
                    key,
                    method: "POST",
                  });
                  job.refresh();
                },
                job.refresh,
              )
            }
          >
            Tạo lại phiếu
          </button>
        </>
      ) : (
        <p>
          {status === "PROCESSING"
            ? "Đang tạo PDF…"
            : status === "PENDING"
              ? "Đang chờ tạo phiếu…"
              : "Đang kiểm tra phiếu…"}
        </p>
      )}
      {action.error && <Notice message={action.error} />}
    </section>
  );
}
function ProofPreview({ id }: { id: string }) {
  const [url, setUrl] = useState(""),
    [error, setError] = useState(""),
    [attempt, retry] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    let objectUrl = "";
    setError("");
    proofImage(id, controller.signal)
      .then((blob) => {
        if (controller.signal.aborted) return;
        objectUrl = URL.createObjectURL(blob);
        setUrl(objectUrl);
      })
      .catch((e) => {
        if (!controller.signal.aborted) setError(errorText(e));
      });
    return () => {
      controller.abort();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [id, attempt]);
  return error ? (
    <Notice message={error} retry={() => retry((x) => x + 1)} />
  ) : url ? (
    <img src={url} alt="Ảnh xác nhận giao hàng" style={{ maxWidth: "100%" }} />
  ) : (
    <p>Đang tải ảnh…</p>
  );
}
function Proofs({ path }: { path: string }) {
  const [page, setPage] = useState(1);
  const [selected, select] = useState("");
  const result = useResource<S["Proof"][]>(
      path + "/proofs?page=" + page + "&pageSize=10",
    ),
    action = useAction();
  return (
    <section>
      <h2>Bằng chứng giao hàng</h2>
      {result.error && <Notice message={result.error} retry={result.refresh} />}
      {result.value ? (
        result.value.data.length ? (
          result.value.data.map((p) => (
            <div key={p.id}>
              <button onClick={() => select(selected === p.id ? "" : p.id)}>
                {selected === p.id ? "Đóng ảnh" : "Xem ảnh"}
              </button>
              {selected === p.id && <ProofPreview key={p.id} id={p.id} />}
              <button
                disabled={action.busy}
                onClick={() =>
                  void action.run(p.id, async () =>
                    download(
                      (
                        await api<S["Download"]>(
                          "/proofs/" + p.id + "/download",
                        )
                      ).data,
                    ),
                  )
                }
              >
                Tải ảnh · {datetime(p.createdAt)}
              </button>
            </div>
          ))
        ) : (
          <p>Chưa có ảnh xác nhận.</p>
        )
      ) : (
        !result.error && "Đang tải ảnh…"
      )}
      {page > 1 && (
        <button onClick={() => setPage((p) => p - 1)}>Trang trước</button>
      )}
      {(result.value?.meta?.total || 0) > page * 10 && (
        <button onClick={() => setPage((p) => p + 1)}>Trang sau</button>
      )}
      {action.error && <Notice message={action.error} />}
    </section>
  );
}
export function Detail({ id }: { id: string }) {
  const path = "/orders/" + encodeURIComponent(id),
    order = useResource<S["Order"]>(path, true);
  const timeline = useResource<S["OrderTimeline"]>(path + "/timeline", true);
  const [cancel, setCancel] = useState(false),
    [reason, setReason] = useState("");
  const action = useAction();
  const refresh = () => {
    order.refresh();
    timeline.refresh();
  };
  const [copy, setCopy] = useState<"idle" | "copied" | "manual">("idle");
  const o = order.value?.data;
  const trackingPath = o ? "/track/" + encodeURIComponent(o.trackingCode) : "";
  const shareUrl = location.origin + trackingPath;
  return (
    <div className="task-page detail-page">
      <Link href="/sender">← Đơn của tôi</Link>
      <SeascapeHeading scene="swell" title="Chi tiết vận đơn" />
      {order.error && <Notice message={order.error} retry={refresh} />}
      {o ? (
        <>
          <section>
            <div className="section-head">
              <h2>{o.trackingCode}</h2>
              <Badge status={o.status} />
            </div>
            <small>Cập nhật lúc {datetime(o.updatedAt)}</small>
            <div className="actions share-actions">
              <button className="primary" onClick={async () => {
                try { await navigator.clipboard.writeText(shareUrl); setCopy("copied"); }
                catch { setCopy("manual"); }
              }}>Sao chép link tra cứu</button>
              <Link href={trackingPath}>Mở trang tra cứu công khai →</Link>
              <a href="#phieu-gui">Xem phiếu gửi</a>
            </div>
            {copy === "copied" && <p role="status">Đã sao chép liên kết.</p>}
            {copy === "manual" && <label>Liên kết để sao chép<input value={shareUrl} readOnly onFocus={e => e.target.select()} /></label>}
            <div className="columns">
              <div>
                <h3>Điểm lấy hàng</h3>
                {o.pickupContactName} · {o.pickupPhone}
                <p>{o.pickupAddress}</p>
              </div>
              <div>
                <h3>Điểm giao hàng</h3>
                {o.recipientName} · {o.recipientPhone}
                <p>{o.deliveryAddress}</p>
              </div>
            </div>
            {o.note && <p>Ghi chú · {o.note}</p>}
            <div className="summary">
              <span>{o.weightGram} g</span>
              <strong>{money(o.feeVnd)}</strong>
            </div>
          </section>
          <DocumentBox path={path + "/document"} />
          <section>
            <h2>Lịch sử vận chuyển</h2>
            {timeline.error && (
              <Notice message={timeline.error} retry={timeline.refresh} />
            )}
            {timeline.value ? (
              <Timeline events={timeline.value.data.events} />
            ) : (
              !timeline.error && "Đang tải lịch sử…"
            )}
          </section>
          {o.status === "DELIVERED" && <Proofs path={path} />}
          {(o.status === "PENDING" || o.status === "ASSIGNED") && (
            <section>
              {cancel ? (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void action.run(
                      "cancel:" + reason.trim(),
                      async (key) => {
                        await api(path + "/cancel", {
                          body: { reason: reason.trim() },
                          key,
                        });
                        setCancel(false);
                        refresh();
                      },
                      refresh,
                    );
                  }}
                >
                  <label>
                    Lý do hủy
                    <textarea
                      required
                      maxLength={500}
                      value={reason}
                      onChange={(e) => setReason(e.target.value)}
                    />
                  </label>
                  <div className="actions">
                    <button type="button" onClick={() => setCancel(false)}>
                      Giữ đơn
                    </button>
                    <button
                      className="danger"
                      disabled={action.busy || !reason.trim()}
                    >
                      Xác nhận hủy
                    </button>
                  </div>
                </form>
              ) : (
                <button onClick={() => setCancel(true)}>Hủy đơn hàng</button>
              )}
            </section>
          )}
          {action.error && <Notice message={action.error} />}
        </>
      ) : (
        !order.error && "Đang tải chi tiết…"
      )}
    </div>
  );
}
