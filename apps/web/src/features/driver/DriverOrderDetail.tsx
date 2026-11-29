import { SeascapeHeading } from "../../shared/SeascapeHeading";
import { useEffect, useState } from "react";
import {
  api,
  download,
  errorText,
  proofImage,
  uploadProof,
  type S,
} from "../../shared/api";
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
import { DriverIncidentSection } from "../incidents/Incidents";

const ALLOWED_PROOF_TYPES = ["image/jpeg", "image/png", "image/webp"];
const MAX_PROOF_BYTES = 5 * 1024 * 1024;

function DriverSlipBox({ path }: { path: string }) {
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
            void action.run("download-doc", async () =>
              download((await api<S["Download"]>(path + "/download")).data),
            )
          }
        >
          Tải phiếu PDF
        </button>
      ) : (
        <p>
          {status === "FAILED"
            ? "Phiếu PDF chưa tạo được (chờ người gửi hoặc điều phối tạo lại)."
            : status === "PROCESSING"
              ? "Đang tạo PDF…"
              : "Đang chờ tạo phiếu…"}
        </p>
      )}
      {action.error && <Notice message={action.error} />}
    </section>
  );
}

function SavedProofPreview({ id }: { id: string }) {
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

function DeliveredProofs({ path }: { path: string }) {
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
                {selected === p.id && <SavedProofPreview id={p.id} />}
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

function InTransitDeliveryBox({
  orderId,
  path,
  onDelivered,
  onChanged,
}: {
  orderId: string;
  path: string;
  onDelivered: (completed: S["Order"]) => void;
  onChanged: () => void;
}) {
  const proofs = useResource<S["Proof"][]>(path + "/proofs?page=1&pageSize=10");
  const [file, setFile] = useState<File | null>(null),
    [localPreview, setLocalPreview] = useState(""),
    [fileError, setFileError] = useState(""),
    [uploading, setUploading] = useState(false),
    [uploadedProof, setUploadedProof] = useState<S["Proof"] | null>(null);
  const [failOpen, setFailOpen] = useState(false),
    [failReason, setFailReason] = useState("");
  const deliverAction = useAction(),
    failAction = useAction();

  useEffect(() => {
    if (!file) {
      setLocalPreview("");
      return;
    }
    const objectUrl = URL.createObjectURL(file);
    setLocalPreview(objectUrl);
    return () => URL.revokeObjectURL(objectUrl);
  }, [file]);

  const savedProof = uploadedProof || proofs.value?.data[0] || null;
  const activeProofId = fileError ? "" : file ? uploadedProof?.id || "" : savedProof?.id || "";

  async function handleUpload() {
    if (!file || uploading) return;
    setUploading(true);
    setFileError("");
    try {
      const res = await uploadProof(orderId, file);
      setUploadedProof(res.data);
      proofs.refresh();
    } catch (e) {
      setUploadedProof(null);
      setFileError(errorText(e));
    } finally {
      setUploading(false);
    }
  }

  return (
    <section>
      <h2>Thực hiện giao hàng</h2>
      <div className="card-list">
        <div className="card-item">
          <h3>1. Tải ảnh bằng chứng giao hàng</h3>
          <small>Chấp nhận JPEG, PNG hoặc WebP, dung lượng tối đa 5 MiB.</small>
          <label>
            Ảnh bằng chứng giao hàng
            <input
              type="file"
              accept="image/jpeg,image/png,image/webp"
              disabled={uploading || deliverAction.busy}
              onChange={(e) => {
                const chosen = e.target.files?.[0] || null;
                setUploadedProof(null);
                if (!chosen) {
                  setFile(null);
                  setFileError("");
                  return;
                }
                if (!ALLOWED_PROOF_TYPES.includes(chosen.type)) {
                  setFile(null);
                  setFileError("Chỉ chấp nhận định dạng ảnh JPEG, PNG hoặc WebP.");
                  return;
                }
                if (chosen.size < 1 || chosen.size > MAX_PROOF_BYTES) {
                  setFile(null);
                  setFileError("Kích thước ảnh vượt quá giới hạn 5 MiB.");
                  return;
                }
                setFileError("");
                setFile(chosen);
              }}
            />
          </label>
          {localPreview && (
            <img
              className="preview-img"
              src={localPreview}
              alt="Xem trước ảnh bằng chứng"
            />
          )}
          {proofs.error && <Notice message={proofs.error} retry={proofs.refresh} />}
          {fileError && <Notice message={fileError} />}
          {file && !uploadedProof && (
            <button
              type="button"
              disabled={uploading || deliverAction.busy}
              onClick={() => void handleUpload()}
            >
              {uploading ? "Đang tải ảnh lên…" : "Tải ảnh bằng chứng"}
            </button>
          )}
          {activeProofId && (
            <p className="status-note" role="status">
              Đã lưu ảnh bằng chứng hợp lệ cho vận đơn này. Bạn có thể xác nhận
              giao thành công.
            </p>
          )}
          <h3>2. Xác nhận hoàn tất giao hàng</h3>
          <button
            type="button"
            className="primary"
            disabled={deliverAction.busy || uploading || !activeProofId}
            onClick={() =>
              void deliverAction.run(
                "deliver:" + activeProofId,
                async (key) => {
                  const res = await api<S["Order"]>(path + "/deliver", {
                    body: { proofId: activeProofId },
                    key,
                  });
                  onDelivered(res.data);
                },
                onChanged,
              )
            }
          >
            {deliverAction.busy
              ? "Đang xác nhận giao…"
              : "Xác nhận giao thành công"}
          </button>
          {deliverAction.error && <Notice message={deliverAction.error} />}
        </div>

        <div className="card-item">
          <h3>Không giao được hàng</h3>
          {failOpen ? (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const trimmed = failReason.trim();
                if (!trimmed) return;
                void failAction.run(
                  "fail-delivery:" + trimmed,
                  async (key) => {
                    await api<S["Order"]>(path + "/fail-delivery", {
                      body: { reason: trimmed },
                      key,
                    });
                    setFailOpen(false);
                    setFailReason("");
                    onChanged();
                  },
                  onChanged,
                );
              }}
            >
              <label>
                Lý do giao thất bại
                <textarea
                  required
                  maxLength={500}
                  rows={2}
                  value={failReason}
                  onChange={(e) => setFailReason(e.target.value)}
                />
              </label>
              <div className="actions">
                <button
                  type="button"
                  disabled={failAction.busy}
                  onClick={() => setFailOpen(false)}
                >
                  Đóng
                </button>
                <button
                  className="danger"
                  disabled={failAction.busy || !failReason.trim()}
                >
                  {failAction.busy
                    ? "Đang gửi báo cáo…"
                    : "Xác nhận giao thất bại"}
                </button>
              </div>
              {failAction.error && <Notice message={failAction.error} />}
            </form>
          ) : (
            <button type="button" onClick={() => setFailOpen(true)}>
              Báo giao thất bại
            </button>
          )}
        </div>
      </div>
    </section>
  );
}

export function DriverOrderDetail({
  id,
  userId,
}: {
  id: string;
  userId: string;
}) {
  const path = "/orders/" + encodeURIComponent(id);
  const [completedOrder, setCompletedOrder] = useState<S["Order"] | null>(null);
  const order = useResource<S["Order"]>(path, !completedOrder),
    timeline = useResource<S["OrderTimeline"]>(
      path + "/timeline",
      !completedOrder,
    );
  const stepAction = useAction();

  const refresh = () => {
    if (completedOrder) return;
    order.refresh();
    timeline.refresh();
  };

  const o = completedOrder || order.value?.data;
  const isMyActiveOrder = Boolean(o && o.currentDriverId === userId);

  return (
    <>
      <Link href="/driver">← Nhiệm vụ của tôi</Link>
      <SeascapeHeading scene="swell" title="Chi tiết nhiệm vụ giao hàng" />
      {!completedOrder && order.error && (
        <Notice message={order.error} retry={refresh} />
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

          {!isMyActiveOrder &&
            o.status !== "DELIVERED" &&
            o.status !== "RETURNED" &&
            o.status !== "CANCELLED" && (
              <Notice message="Bạn không còn là tài xế phụ trách đơn hàng này." />
            )}

          {isMyActiveOrder && o.status === "ASSIGNED" && (
            <section>
              <h2>Nhận hàng tại điểm lấy</h2>
              <button
                className="primary"
                disabled={stepAction.busy}
                onClick={() =>
                  void stepAction.run(
                    "pickup:" + o.id,
                    async (key) => {
                      await api<S["Order"]>(path + "/pickup", {
                        method: "POST",
                        key,
                      });
                      refresh();
                    },
                    refresh,
                  )
                }
              >
                {stepAction.busy
                  ? "Đang xác nhận…"
                  : "Xác nhận đã lấy hàng"}
              </button>
              {stepAction.error && <Notice message={stepAction.error} />}
            </section>
          )}

          {isMyActiveOrder && o.status === "PICKED_UP" && (
            <section>
              <h2>Xuất phát giao hàng</h2>
              <button
                className="primary"
                disabled={stepAction.busy}
                onClick={() =>
                  void stepAction.run(
                    "start-delivery:" + o.id,
                    async (key) => {
                      await api<S["Order"]>(path + "/start-delivery", {
                        method: "POST",
                        key,
                      });
                      refresh();
                    },
                    refresh,
                  )
                }
              >
                {stepAction.busy
                  ? "Đang cập nhật…"
                  : "Bắt đầu giao hàng"}
              </button>
              {stepAction.error && <Notice message={stepAction.error} />}
            </section>
          )}

          {isMyActiveOrder && o.status === "IN_TRANSIT" && (
            <InTransitDeliveryBox
              orderId={o.id}
              path={path}
              onDelivered={setCompletedOrder}
              onChanged={refresh}
            />
          )}

          {completedOrder && (
            <section>
              <h2>Hoàn tất nhiệm vụ</h2>
              <p className="status-note" role="status">
                Đã giao hàng thành công và ghi nhận ảnh bằng chứng. Nhiệm vụ của
                bạn với vận đơn này đã hoàn tất.
              </p>
              <Link className="button primary" href="/driver">
                Về danh sách nhiệm vụ
              </Link>
            </section>
          )}

          {isMyActiveOrder && o.status === "DELIVERY_FAILED" && (
            <section>
              <h2>Chờ điều phối xử lý</h2>
              <p className="status-note">
                Đơn hàng đang ở trạng thái giao thất bại. Vui lòng giữ nguyên
                kiện hàng và chờ điều phối viên xác nhận cho giao lại hoặc hoàn
                hàng.
              </p>
            </section>
          )}

          {isMyActiveOrder &&
            (o.status === "PICKED_UP" || o.status === "IN_TRANSIT") && (
              <DriverIncidentSection
                order={o}
                userId={userId}
                onChanged={refresh}
              />
            )}

          {!completedOrder && o.status === "DELIVERED" && (
            <DeliveredProofs path={path} />
          )}

          {!completedOrder && <DriverSlipBox path={path + "/document"} />}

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
        </>
      ) : (
        !order.error && <p>Đang tải chi tiết…</p>
      )}
    </>
  );
}
