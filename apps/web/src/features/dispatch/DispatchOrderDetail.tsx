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
import { OrderIncidentHandoverBox } from "../handovers/Handovers";

function DispatchDocumentBox({ path }: { path: string }) {
  const job = useResource<S["DocumentJob"]>(path, true),
    action = useAction();
  const status = job.value?.data.status;
  return (
    <section>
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
          <p>Chưa tạo được phiếu PDF.</p>
          <button
            disabled={action.busy}
            onClick={() =>
              void action.run(
                "retry-doc",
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

function DispatchProofPreview({ id }: { id: string }) {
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
    <img
      className="preview-img"
      src={url}
      alt="Ảnh xác nhận giao hàng"
    />
  ) : (
    <p>Đang tải ảnh…</p>
  );
}

function DispatchProofsBox({ path }: { path: string }) {
  const [selected, select] = useState("");
  const result = useResource<S["Proof"][]>(path + "/proofs?page=1&pageSize=10"),
    action = useAction();
  return (
    <section>
      <h2>Bằng chứng giao hàng</h2>
      {result.error && <Notice message={result.error} retry={result.refresh} />}
      {result.value ? (
        result.value.data.length ? (
          <div className="card-list">
            {result.value.data.map((p) => (
              <div key={p.id} className="card-item">
                <small>
                  Đã lưu lúc {datetime(p.createdAt)} ·{" "}
                  {Math.max(1, Math.round(p.sizeBytes / 1024))} KB
                </small>
                <div className="actions">
                  <button
                    type="button"
                    onClick={() => select(selected === p.id ? "" : p.id)}
                  >
                    {selected === p.id ? "Đóng ảnh" : "Xem ảnh"}
                  </button>
                  <button
                    type="button"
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
                    Tải ảnh
                  </button>
                </div>
                {selected === p.id && <DispatchProofPreview id={p.id} />}
              </div>
            ))}
          </div>
        ) : (
          <p>Chưa có ảnh xác nhận.</p>
        )
      ) : (
        !result.error && <p>Đang tải ảnh…</p>
      )}
      {action.error && <Notice message={action.error} />}
    </section>
  );
}

export function DispatchOrderDetail({ id }: { id: string }) {
  const path = "/orders/" + encodeURIComponent(id),
    order = useResource<S["Order"]>(path, true),
    timeline = useResource<S["OrderTimeline"]>(path + "/timeline", true),
    drivers = useResource<S["User"][]>("/drivers?page=1&pageSize=100", true);

  const [selectedDriver, setSelectedDriver] = useState("");
  const [cancelOpen, setCancelOpen] = useState(false),
    [cancelReason, setCancelReason] = useState("");
  const [failedMode, setFailedMode] = useState<"" | "retry" | "return">(""),
    [failedReason, setFailedReason] = useState("");

  const assignAction = useAction(),
    cancelAction = useAction(),
    failedAction = useAction();

  const refresh = () => {
    order.refresh();
    timeline.refresh();
    drivers.refresh();
  };

  const o = order.value?.data;
  const activeDrivers = (drivers.value?.data || []).filter((d) => d.isActive);
  const selectableDrivers =
    o?.status === "ASSIGNED"
      ? activeDrivers.filter((d) => d.id !== o.currentDriverId)
      : activeDrivers;

  useEffect(() => {
    if (
      selectableDrivers.length &&
      !selectableDrivers.some((d) => d.id === selectedDriver)
    ) {
      setSelectedDriver(selectableDrivers[0].id);
    } else if (!selectableDrivers.length && selectedDriver) {
      setSelectedDriver("");
    }
  }, [selectableDrivers, selectedDriver]);

  const currentDriverName = o?.currentDriverId
    ? activeDrivers.find((d) => d.id === o.currentDriverId)?.displayName ||
      o.currentDriverId
    : "Chưa phân công";

  return (
    <>
      <Link href="/dispatch">← Danh sách vận đơn</Link>
      <h1>Điều phối vận đơn</h1>
      {order.error && <Notice message={order.error} retry={refresh} />}
      {drivers.error && (
        <Notice message={drivers.error} retry={drivers.refresh} />
      )}
      {o ? (
        <>
          <section>
            <div className="section-head">
              <h2>{o.trackingCode}</h2>
              <Badge status={o.status} />
            </div>
            <Link href={"/track/" + o.trackingCode}>
              Mở trang tra cứu công khai →
            </Link>
            <p>
              <strong>Tài xế hiện tại:</strong> {currentDriverName}
            </p>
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

          {(o.status === "PENDING" || o.status === "ASSIGNED") && (
            <section>
              <h2>
                {o.status === "PENDING"
                  ? "Phân công tài xế"
                  : "Đổi tài xế trước khi lấy hàng"}
              </h2>
              {selectableDrivers.length ? (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (!selectedDriver) return;
                    const mode =
                      o.status === "PENDING" ? "assign" : "reassign";
                    void assignAction.run(
                      `${mode}:${o.id}:${selectedDriver}:${o.version}`,
                      async (key) => {
                        await api<S["Order"]>(`${path}/${mode}`, {
                          body: { driverId: selectedDriver },
                          key,
                        });
                        refresh();
                      },
                      refresh,
                    );
                  }}
                >
                  <label>
                    {o.status === "PENDING"
                      ? "Tài xế nhận nhiệm vụ"
                      : "Tài xế thay thế"}
                    <select
                      required
                      value={selectedDriver}
                      onChange={(e) => setSelectedDriver(e.target.value)}
                    >
                      {selectableDrivers.map((d) => (
                        <option key={d.id} value={d.id}>
                          {d.displayName} ({d.email})
                        </option>
                      ))}
                    </select>
                  </label>
                  <button
                    className="primary"
                    disabled={assignAction.busy || !selectedDriver}
                  >
                    {assignAction.busy
                      ? "Đang lưu phân công…"
                      : o.status === "PENDING"
                        ? "Phân công tài xế"
                        : "Đổi tài xế"}
                  </button>
                  {assignAction.error && (
                    <Notice message={assignAction.error} />
                  )}
                </form>
              ) : (
                <div className="card-item">
                  <p>
                    Hiện chưa có tài xế nào đang bật trạng thái{" "}
                    <strong>Sẵn sàng nhận đơn</strong> phù hợp để phân công.
                  </p>
                  <button type="button" onClick={drivers.refresh}>
                    Làm mới danh sách tài xế
                  </button>
                </div>
              )}
            </section>
          )}

          {o.status === "DELIVERY_FAILED" && (
            <section>
              <h2>Xử lý đơn giao thất bại</h2>
              <p>
                Hàng vẫn đang do tài xế phụ trách giữ. Chọn cho giao lại hoặc
                xác nhận hàng đã được hoàn trả thực tế.
              </p>
              {!failedMode ? (
                <div className="actions">
                  <button
                    type="button"
                    className="primary"
                    onClick={() => {
                      setFailedMode("retry");
                      setFailedReason("");
                    }}
                  >
                    Cho giao lại
                  </button>
                  <button
                    type="button"
                    className="danger"
                    onClick={() => {
                      setFailedMode("return");
                      setFailedReason("");
                    }}
                  >
                    Xác nhận hoàn hàng
                  </button>
                </div>
              ) : (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    const trimmed = failedReason.trim();
                    if (!trimmed) return;
                    const endpoint =
                      failedMode === "retry" ? "retry-delivery" : "return";
                    void failedAction.run(
                      `${endpoint}:${o.id}:${trimmed}`,
                      async (key) => {
                        await api<S["Order"]>(`${path}/${endpoint}`, {
                          body: { reason: trimmed },
                          key,
                        });
                        setFailedMode("");
                        setFailedReason("");
                        refresh();
                      },
                      refresh,
                    );
                  }}
                >
                  <p className="status-note">
                    {failedMode === "retry"
                      ? "Xác nhận chuyển vận đơn về trạng thái Đang giao cho tài xế hiện tại."
                      : "Xác nhận kiện hàng đã hoàn trả thực tế về người gửi (trạng thái Đã hoàn hàng)."}
                  </p>
                  <label>
                    {failedMode === "retry"
                      ? "Lý do cho giao lại"
                      : "Lý do hoàn hàng"}
                    <textarea
                      required
                      maxLength={500}
                      rows={2}
                      value={failedReason}
                      onChange={(e) => setFailedReason(e.target.value)}
                    />
                  </label>
                  <div className="actions">
                    <button
                      type="button"
                      disabled={failedAction.busy}
                      onClick={() => setFailedMode("")}
                    >
                      Quay lại
                    </button>
                    <button
                      className={failedMode === "retry" ? "primary" : "danger"}
                      disabled={failedAction.busy || !failedReason.trim()}
                    >
                      {failedAction.busy
                        ? "Đang cập nhật…"
                        : failedMode === "retry"
                          ? "Xác nhận cho giao lại"
                          : "Xác nhận đã hoàn hàng"}
                    </button>
                  </div>
                  {failedAction.error && (
                    <Notice message={failedAction.error} />
                  )}
                </form>
              )}
            </section>
          )}

          {(o.status === "PICKED_UP" || o.status === "IN_TRANSIT") && (
            <OrderIncidentHandoverBox
              order={o}
              drivers={activeDrivers}
              onChanged={refresh}
            />
          )}

          {o.status === "DELIVERED" && <DispatchProofsBox path={path} />}

          <DispatchDocumentBox path={path + "/document"} />

          <section>
            <h2>Lịch sử vận chuyển</h2>
            {timeline.error && (
              <Notice message={timeline.error} retry={timeline.refresh} />
            )}
            {timeline.value ? (
              <Timeline events={timeline.value.data.events} />
            ) : (
              !timeline.error && <p>Đang tải lịch sử…</p>
            )}
          </section>

          {(o.status === "PENDING" || o.status === "ASSIGNED") && (
            <section>
              {cancelOpen ? (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    const trimmed = cancelReason.trim();
                    if (!trimmed) return;
                    void cancelAction.run(
                      "dispatch-cancel:" + o.id + ":" + trimmed,
                      async (key) => {
                        await api<S["Order"]>(path + "/cancel", {
                          body: { reason: trimmed },
                          key,
                        });
                        setCancelOpen(false);
                        setCancelReason("");
                        refresh();
                      },
                      refresh,
                    );
                  }}
                >
                  <label>
                    Lý do hủy đơn
                    <textarea
                      required
                      maxLength={500}
                      rows={2}
                      value={cancelReason}
                      onChange={(e) => setCancelReason(e.target.value)}
                    />
                  </label>
                  <div className="actions">
                    <button
                      type="button"
                      disabled={cancelAction.busy}
                      onClick={() => setCancelOpen(false)}
                    >
                      Giữ đơn
                    </button>
                    <button
                      className="danger"
                      disabled={cancelAction.busy || !cancelReason.trim()}
                    >
                      {cancelAction.busy ? "Đang hủy…" : "Xác nhận hủy đơn"}
                    </button>
                  </div>
                  {cancelAction.error && (
                    <Notice message={cancelAction.error} />
                  )}
                </form>
              ) : (
                <button type="button" onClick={() => setCancelOpen(true)}>
                  Hủy đơn hàng
                </button>
              )}
            </section>
          )}
        </>
      ) : (
        !order.error && <p>Đang tải chi tiết…</p>
      )}
    </>
  );
}
