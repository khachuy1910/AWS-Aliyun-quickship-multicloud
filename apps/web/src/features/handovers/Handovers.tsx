import { useEffect, useState } from "react";
import { ApiError, api, errorText, type S } from "../../shared/api";
import {
  datetime,
  Link,
  Notice,
  useAction,
  useResource,
} from "../../shared/ui";
import { incidentStatusLabels } from "../incidents/Incidents";

export const handoverStatusLabels: Record<S["Handover"]["status"], string> = {
  PENDING: "Chờ xác nhận",
  CONFIRMED: "Đã bàn giao",
  EXPIRED: "Đã hết hạn",
  LOCKED: "Đã khóa (sai quá 5 lần)",
  CANCELLED: "Đã hủy",
};

function useNow(active: boolean) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    setNow(Date.now());
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [active]);
  return now;
}

function formatRemaining(expiresAt: string, nowMs: number) {
  const diffSec = Math.floor((Date.parse(expiresAt) - nowMs) / 1000);
  if (diffSec <= 0) return "Đã quá hạn";
  const mins = Math.floor(diffSec / 60);
  const secs = diffSec % 60;
  return `Còn ${mins}:${String(secs).padStart(2, "0")}`;
}

function OneTimeCodeBanner({
  created,
  toDriverName,
  onDismiss,
}: {
  created: S["CreatedHandover"];
  toDriverName: string;
  onDismiss: () => void;
}) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="code-box" role="status" aria-live="polite">
      <strong>Mã xác nhận bàn giao 1 lần (6 chữ số)</strong>
      <div className="code-value" data-testid="handover-one-time-code">
        {created.confirmationCode}
      </div>
      <p>
        Gửi riêng mã này cho tài xế đang giữ hàng để đọc cho tài xế nhận (
        <strong>{toDriverName}</strong>) khi bàn giao thực tế. Mã chỉ hiển thị
        một lần và hết hạn lúc {datetime(created.handover.expiresAt)}.
      </p>
      <div className="actions">
        <button
          type="button"
          onClick={() => {
            void navigator.clipboard
              ?.writeText(created.confirmationCode)
              .then(() => setCopied(true))
              .catch(() => setCopied(false));
          }}
        >
          {copied ? "Đã sao chép mã" : "Sao chép mã"}
        </button>
        <button type="button" onClick={onDismiss}>
          Đã lưu mã, ẩn thông báo
        </button>
      </div>
    </div>
  );
}

export function DriverHandoverAlert({ userId }: { userId: string }) {
  const handovers = useResource<S["Handover"][]>(
    "/handovers?page=1&pageSize=20",
    true,
  );
  const pending = (handovers.value?.data || []).filter(
    (h) => h.status === "PENDING",
  );
  if (!pending.length) return null;
  const incomingCount = pending.filter((h) => h.toDriverId === userId).length;
  return (
    <div className="status-note" role="status">
      <strong>
        {incomingCount > 0
          ? `Bạn có ${incomingCount} yêu cầu nhận bàn giao đơn hàng đang chờ mã xác nhận.`
          : `Bạn có ${pending.length} đơn hàng đang chờ bàn giao cho tài xế khác.`}
      </strong>{" "}
      <Link href="/driver/handovers">Mở bàn giao đơn hàng →</Link>
    </div>
  );
}

function IncomingHandoverCard({
  handover,
  nowMs,
  onConfirmed,
  onFailure,
  onRefresh,
}: {
  handover: S["Handover"];
  nowMs: number;
  onConfirmed: (h: S["Handover"]) => void;
  onFailure: (handoverId: string, message: string) => void;
  onRefresh: () => void;
}) {
  const [code, setCode] = useState(""),
    [outcomeNote, setOutcomeNote] = useState("");
  const action = useAction();
  const expiredByClock =
    handover.status === "PENDING" && Date.parse(handover.expiresAt) <= nowMs;
  const effectiveStatus: S["Handover"]["status"] = expiredByClock
    ? "EXPIRED"
    : handover.status;

  return (
    <div className="card-item">
      <div className="section-head">
        <strong>Nhận bàn giao vận đơn</strong>
        <span>{handoverStatusLabels[effectiveStatus]}</span>
      </div>
      <small>
        Mã vận đơn (ID): {handover.orderId.slice(0, 8)} · Tạo lúc{" "}
        {datetime(handover.createdAt)} · Hết hạn {datetime(handover.expiresAt)}{" "}
        {effectiveStatus === "PENDING" &&
          `(${formatRemaining(handover.expiresAt, nowMs)})`}
      </small>

      {effectiveStatus === "EXPIRED" && (
        <Notice message="Mã bàn giao đã hết hạn (quá 15 phút). Vui lòng báo điều phối viên tạo yêu cầu bàn giao mới." />
      )}
      {effectiveStatus === "LOCKED" && (
        <Notice message="Yêu cầu bàn giao đã bị khóa do nhập sai mã quá 5 lần. Vui lòng báo điều phối viên tạo yêu cầu mới." />
      )}
      {effectiveStatus === "CANCELLED" && (
        <p>Yêu cầu bàn giao này đã bị điều phối viên hủy.</p>
      )}
      {effectiveStatus === "CONFIRMED" && (
        <div className="status-note">
          <strong>Đã nhận bàn giao thành công.</strong>{" "}
          <Link href={"/driver/orders/" + handover.orderId}>
            Mở nhiệm vụ để tiếp tục giao →
          </Link>
        </div>
      )}

      {effectiveStatus === "PENDING" && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const trimmed = code.trim();
            if (!/^[0-9]{6}$/.test(trimmed)) return;
            setOutcomeNote("");
            void action.run(
              `confirm:${handover.id}:${trimmed}`,
              async (key) => {
                const res = await api<S["Handover"]>(
                  `/handovers/${encodeURIComponent(handover.id)}/confirm`,
                  {
                    body: { code: trimmed },
                    key,
                  },
                );
                setCode("");
                onConfirmed(res.data);
                onRefresh();
              },
              (err) => {
                const msg =
                  err instanceof ApiError && err.message
                    ? err.message
                    : errorText(err);
                setOutcomeNote(msg);
                onFailure(handover.id, msg);
                onRefresh();
              },
            );
          }}
        >
          <label>
            Mã xác nhận 6 chữ số (nhận từ tài xế bàn giao)
            <input
              type="text"
              inputMode="numeric"
              pattern="[0-9]{6}"
              maxLength={6}
              placeholder="Nhập 6 chữ số"
              required
              value={code}
              onChange={(e) =>
                setCode(e.target.value.replace(/\D+/g, "").slice(0, 6))
              }
            />
          </label>
          <button
            className="primary"
            disabled={action.busy || code.length !== 6}
          >
            {action.busy ? "Đang xác minh mã…" : "Xác nhận nhận bàn giao"}
          </button>
          {(outcomeNote || action.error) && (
            <Notice message={outcomeNote || action.error} />
          )}
        </form>
      )}
    </div>
  );
}

export function DriverHandoversPage({ userId }: { userId: string }) {
  const handovers = useResource<S["Handover"][]>(
    "/handovers?page=1&pageSize=20",
    true,
  );
  const [confirmedItems, setConfirmedItems] = useState<S["Handover"][]>([]),
    [lastFailure, setLastFailure] = useState<{
      id: string;
      message: string;
    } | null>(null);
  const rows = handovers.value?.data || [];
  const hasPending = rows.some((h) => h.status === "PENDING");
  const nowMs = useNow(hasPending);

  const incoming = rows.filter((h) => h.toDriverId === userId);
  const outgoing = rows.filter((h) => h.fromDriverId === userId);
  const extraConfirmed = confirmedItems.filter(
    (c) => !rows.some((r) => r.id === c.id),
  );
  const detachedFailure =
    lastFailure && !incoming.some((h) => h.id === lastFailure.id)
      ? lastFailure.message
      : "";

  return (
    <>
      <nav className="subnav" aria-label="Điều hướng tài xế">
        <Link href="/driver">Nhiệm vụ của tôi</Link>
        <Link href="/driver/handovers" aria-current="page">
          Bàn giao đơn hàng
        </Link>
      </nav>
      <h1>Bàn giao đơn hàng</h1>
      {handovers.error && (
        <Notice message={handovers.error} retry={handovers.refresh} />
      )}

      {extraConfirmed.length > 0 && (
        <section>
          <h2>Vừa nhận bàn giao thành công</h2>
          <div className="card-list">
            {extraConfirmed.map((h) => (
              <div key={h.id} className="card-item" role="status">
                <strong>
                  Quyền phụ trách vận đơn đã chuyển sang tài khoản của bạn.
                </strong>
                <Link
                  className="button primary"
                  href={"/driver/orders/" + h.orderId}
                >
                  Mở nhiệm vụ giao hàng →
                </Link>
              </div>
            ))}
          </div>
        </section>
      )}

      <section>
        <h2>Đơn chờ tôi nhận bàn giao</h2>
        {detachedFailure && <Notice message={detachedFailure} />}
        {handovers.value ? (
          incoming.length ? (
            <div className="card-list">
              {incoming.map((h) => (
                <IncomingHandoverCard
                  key={h.id}
                  handover={h}
                  nowMs={nowMs}
                  onConfirmed={(confirmed) => {
                    setLastFailure(null);
                    setConfirmedItems((prev) => [
                      confirmed,
                      ...prev.filter((x) => x.id !== confirmed.id),
                    ]);
                  }}
                  onFailure={(id, message) => setLastFailure({ id, message })}
                  onRefresh={handovers.refresh}
                />
              ))}
            </div>
          ) : (
            <p>Không có yêu cầu nhận bàn giao nào đang chờ bạn xác nhận.</p>
          )
        ) : (
          !handovers.error && <p>Đang tải yêu cầu bàn giao…</p>
        )}
      </section>

      <section>
        <h2>Đơn tôi đang chuyển giao</h2>
        {handovers.value ? (
          outgoing.length ? (
            <div className="card-list">
              {outgoing.map((h) => {
                const expiredByClock =
                  h.status === "PENDING" && Date.parse(h.expiresAt) <= nowMs;
                const effectiveStatus = expiredByClock ? "EXPIRED" : h.status;
                return (
                  <div key={h.id} className="card-item">
                    <div className="section-head">
                      <Link href={"/driver/orders/" + h.orderId}>
                        Vận đơn {h.orderId.slice(0, 8)}
                      </Link>
                      <span>{handoverStatusLabels[effectiveStatus]}</span>
                    </div>
                    <small>
                      Hết hạn {datetime(h.expiresAt)}{" "}
                      {effectiveStatus === "PENDING" &&
                        `(${formatRemaining(h.expiresAt, nowMs)})`}
                    </small>
                    <p>
                      {effectiveStatus === "PENDING"
                        ? "Nhận mã 6 chữ số từ điều phối viên và cung cấp trực tiếp cho tài xế nhận tại điểm bàn giao."
                        : effectiveStatus === "CONFIRMED"
                          ? "Đã chuyển quyền phụ trách đơn hàng cho tài xế mới."
                          : handoverStatusLabels[effectiveStatus]}
                    </p>
                  </div>
                );
              })}
            </div>
          ) : (
            <p>Không có yêu cầu chuyển giao nào từ tài khoản của bạn.</p>
          )
        ) : (
          !handovers.error && <p>Đang tải dữ liệu…</p>
        )}
      </section>
    </>
  );
}

function CancelHandoverInline({
  handoverId,
  onDone,
}: {
  handoverId: string;
  onDone: () => void;
}) {
  const [open, setOpen] = useState(false),
    [reason, setReason] = useState("");
  const action = useAction();
  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)}>
        Hủy yêu cầu bàn giao
      </button>
    );
  }
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        const trimmed = reason.trim();
        if (!trimmed) return;
        void action.run(
          `cancel-handover:${handoverId}:${trimmed}`,
          async (key) => {
            await api<S["Handover"]>(
              `/handovers/${encodeURIComponent(handoverId)}/cancel`,
              {
                body: { reason: trimmed },
                key,
              },
            );
            setOpen(false);
            setReason("");
            onDone();
          },
          onDone,
        );
      }}
    >
      <label>
        Lý do hủy bàn giao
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
          onClick={() => setOpen(false)}
        >
          Đóng
        </button>
        <button className="danger" disabled={action.busy || !reason.trim()}>
          {action.busy ? "Đang hủy…" : "Xác nhận hủy bàn giao"}
        </button>
      </div>
      {action.error && <Notice message={action.error} />}
    </form>
  );
}

export function OrderIncidentHandoverBox({
  order,
  drivers,
  onChanged,
}: {
  order: S["Order"];
  drivers: S["User"][];
  onChanged: () => void;
}) {
  const incidents = useResource<S["Incident"][]>(
      "/incidents?page=1&pageSize=50",
      true,
    ),
    handovers = useResource<S["Handover"][]>(
      "/handovers?page=1&pageSize=50",
      true,
    );
  const [toDriverId, setToDriverId] = useState(""),
    [issued, setIssued] = useState<S["CreatedHandover"] | null>(null);
  const createAction = useAction();

  const orderIncidents = (incidents.value?.data || []).filter(
    (i) => i.orderId === order.id,
  );
  const openIncident = orderIncidents.find((i) => i.status === "OPEN");
  const orderHandovers = (handovers.value?.data || []).filter(
    (h) => h.orderId === order.id,
  );
  const nowMs = useNow(orderHandovers.some((h) => h.status === "PENDING"));
  const activeHandover = orderHandovers.find(
    (h) => h.status === "PENDING" && Date.parse(h.expiresAt) > nowMs,
  );

  const candidates = drivers.filter(
    (d) =>
      d.isActive &&
      d.id !== order.currentDriverId &&
      (!openIncident || d.id !== openIncident.reportedBy),
  );

  useEffect(() => {
    if (candidates.length && !candidates.some((d) => d.id === toDriverId)) {
      setToDriverId(candidates[0].id);
    } else if (!candidates.length && toDriverId) {
      setToDriverId("");
    }
  }, [candidates, toDriverId]);

  const driverName = (id: string) =>
    drivers.find((d) => d.id === id)?.displayName || id.slice(0, 8);

  if (!orderIncidents.length && !orderHandovers.length && !issued) return null;

  const refreshAll = () => {
    incidents.refresh();
    handovers.refresh();
    onChanged();
  };

  return (
    <section>
      <h2>Sự cố &amp; Bàn giao trên đường</h2>
      {issued && (
        <OneTimeCodeBanner
          created={issued}
          toDriverName={driverName(issued.handover.toDriverId)}
          onDismiss={() => setIssued(null)}
        />
      )}
      {openIncident && (
        <div className="card-item">
          <div className="section-head">
            <strong>Sự cố tài xế báo cáo</strong>
            <span>{incidentStatusLabels[openIncident.status]}</span>
          </div>
          <p>Lý do: {openIncident.reason}</p>
          <small>
            Tài xế báo: {driverName(openIncident.reportedBy)} ·{" "}
            {datetime(openIncident.createdAt)}
          </small>

          {!activeHandover && (
            <>
              {candidates.length ? (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (!toDriverId) return;
                    void createAction.run(
                      `handover:${openIncident.id}:${toDriverId}`,
                      async (key) => {
                        const res = await api<S["CreatedHandover"]>(
                          "/handovers",
                          {
                            body: {
                              incidentId: openIncident.id,
                              toDriverId,
                            },
                            key,
                          },
                        );
                        setIssued(res.data);
                        refreshAll();
                      },
                      refreshAll,
                    );
                  }}
                >
                  <label>
                    Chọn tài xế nhận bàn giao
                    <select
                      required
                      value={toDriverId}
                      onChange={(e) => setToDriverId(e.target.value)}
                    >
                      {candidates.map((d) => (
                        <option key={d.id} value={d.id}>
                          {d.displayName} ({d.email})
                        </option>
                      ))}
                    </select>
                  </label>
                  <button
                    className="primary"
                    disabled={createAction.busy || !toDriverId}
                  >
                    {createAction.busy
                      ? "Đang tạo bàn giao…"
                      : "Tạo bàn giao & cấp mã 6 số"}
                  </button>
                  {createAction.error && (
                    <Notice message={createAction.error} />
                  )}
                </form>
              ) : (
                <div className="actions">
                  <p>
                    Hiện chưa có tài xế khác đang bật{" "}
                    <strong>Sẵn sàng nhận đơn</strong> để nhận bàn giao.
                  </p>
                  <button type="button" onClick={refreshAll}>
                    Làm mới danh sách
                  </button>
                </div>
              )}
            </>
          )}
        </div>
      )}

      {orderHandovers.length > 0 && (
        <div className="card-list">
          {orderHandovers.map((h) => {
            const expiredByClock =
              h.status === "PENDING" && Date.parse(h.expiresAt) <= nowMs;
            const effectiveStatus = expiredByClock ? "EXPIRED" : h.status;
            return (
              <div key={h.id} className="card-item">
                <div className="section-head">
                  <strong>
                    {driverName(h.fromDriverId)} → {driverName(h.toDriverId)}
                  </strong>
                  <span>{handoverStatusLabels[effectiveStatus]}</span>
                </div>
                <small>
                  Hết hạn {datetime(h.expiresAt)}{" "}
                  {effectiveStatus === "PENDING" &&
                    `(${formatRemaining(h.expiresAt, nowMs)})`}
                </small>
                {effectiveStatus === "PENDING" && (
                  <CancelHandoverInline
                    handoverId={h.id}
                    onDone={refreshAll}
                  />
                )}
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}

function IncidentCreateHandoverForm({
  incident,
  candidates,
  onCreated,
  onRefresh,
}: {
  incident: S["Incident"];
  candidates: S["User"][];
  onCreated: (res: S["CreatedHandover"]) => void;
  onRefresh: () => void;
}) {
  const [toDriverId, setToDriverId] = useState(candidates[0]?.id || "");
  const action = useAction();

  useEffect(() => {
    if (candidates.length && !candidates.some((d) => d.id === toDriverId)) {
      setToDriverId(candidates[0].id);
    }
  }, [candidates, toDriverId]);

  if (!candidates.length) {
    return (
      <div className="actions">
        <small>
          Chưa có tài xế khác đang bật <strong>Sẵn sàng nhận đơn</strong> để
          nhận bàn giao.
        </small>
        <button type="button" onClick={onRefresh}>
          Làm mới danh sách
        </button>
      </div>
    );
  }

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (!toDriverId) return;
        void action.run(
          `create-handover:${incident.id}:${toDriverId}`,
          async (key) => {
            const res = await api<S["CreatedHandover"]>("/handovers", {
              body: { incidentId: incident.id, toDriverId },
              key,
            });
            onCreated(res.data);
            onRefresh();
          },
          onRefresh,
        );
      }}
    >
      <label>
        Tài xế nhận bàn giao
        <select
          required
          value={toDriverId}
          onChange={(e) => setToDriverId(e.target.value)}
        >
          {candidates.map((d) => (
            <option key={d.id} value={d.id}>
              {d.displayName} ({d.email})
            </option>
          ))}
        </select>
      </label>
      <button className="primary" disabled={action.busy || !toDriverId}>
        {action.busy ? "Đang cấp mã…" : "Tạo bàn giao & cấp mã 6 số"}
      </button>
      {action.error && <Notice message={action.error} />}
    </form>
  );
}

export function DispatchHandoversPage() {
  const incidents = useResource<S["Incident"][]>(
      "/incidents?page=1&pageSize=20",
      true,
    ),
    handovers = useResource<S["Handover"][]>(
      "/handovers?page=1&pageSize=20",
      true,
    ),
    drivers = useResource<S["User"][]>("/drivers?page=1&pageSize=100", true);
  const [issued, setIssued] = useState<S["CreatedHandover"] | null>(null);

  const handoverRows = handovers.value?.data || [];
  const incidentRows = incidents.value?.data || [];
  const activeDrivers = (drivers.value?.data || []).filter((d) => d.isActive);
  const nowMs = useNow(handoverRows.some((h) => h.status === "PENDING"));

  const driverName = (id: string) =>
    activeDrivers.find((d) => d.id === id)?.displayName || id.slice(0, 8);

  const refreshAll = () => {
    incidents.refresh();
    handovers.refresh();
    drivers.refresh();
  };

  return (
    <>
      <nav className="subnav" aria-label="Điều hướng điều phối">
        <Link href="/dispatch">Danh sách vận đơn</Link>
        <Link href="/dispatch/handovers" aria-current="page">
          Sự cố &amp; Bàn giao
        </Link>
      </nav>
      <h1>Sự cố &amp; Bàn giao đơn hàng</h1>

      {issued && (
        <OneTimeCodeBanner
          created={issued}
          toDriverName={driverName(issued.handover.toDriverId)}
          onDismiss={() => setIssued(null)}
        />
      )}

      {incidents.error && (
        <Notice message={incidents.error} retry={incidents.refresh} />
      )}
      {handovers.error && (
        <Notice message={handovers.error} retry={handovers.refresh} />
      )}

      <section>
        <h2>Sự cố tài xế báo cáo</h2>
        {incidents.value ? (
          incidentRows.length ? (
            <div className="card-list">
              {incidentRows.map((inc) => {
                const pendingHandover = handoverRows.find(
                  (h) =>
                    h.orderId === inc.orderId &&
                    h.status === "PENDING" &&
                    Date.parse(h.expiresAt) > nowMs,
                );
                const candidates = activeDrivers.filter(
                  (d) => d.id !== inc.reportedBy,
                );
                return (
                  <div key={inc.id} className="card-item">
                    <div className="section-head">
                      <Link href={"/dispatch/orders/" + inc.orderId}>
                        Vận đơn {inc.orderId.slice(0, 8)}
                      </Link>
                      <span>{incidentStatusLabels[inc.status]}</span>
                    </div>
                    <p>Lý do: {inc.reason}</p>
                    <small>
                      Báo bởi {driverName(inc.reportedBy)} ·{" "}
                      {datetime(inc.createdAt)}
                    </small>
                    {inc.status === "OPEN" && !pendingHandover && (
                      <IncidentCreateHandoverForm
                        incident={inc}
                        candidates={candidates}
                        onCreated={setIssued}
                        onRefresh={refreshAll}
                      />
                    )}
                    {inc.status === "OPEN" && pendingHandover && (
                      <small>
                        Đã có yêu cầu bàn giao đang chờ xác nhận cho vận đơn
                        này.
                      </small>
                    )}
                  </div>
                );
              })}
            </div>
          ) : (
            <p>Hiện không có sự cố nào được ghi nhận.</p>
          )
        ) : (
          !incidents.error && <p>Đang tải danh sách sự cố…</p>
        )}
      </section>

      <section>
        <h2>Lịch sử &amp; yêu cầu bàn giao</h2>
        {handovers.value ? (
          handoverRows.length ? (
            <div className="card-list">
              {handoverRows.map((h) => {
                const expiredByClock =
                  h.status === "PENDING" && Date.parse(h.expiresAt) <= nowMs;
                const effectiveStatus = expiredByClock ? "EXPIRED" : h.status;
                return (
                  <div key={h.id} className="card-item">
                    <div className="section-head">
                      <Link href={"/dispatch/orders/" + h.orderId}>
                        Vận đơn {h.orderId.slice(0, 8)}
                      </Link>
                      <span>{handoverStatusLabels[effectiveStatus]}</span>
                    </div>
                    <p>
                      Từ <strong>{driverName(h.fromDriverId)}</strong> → Sang{" "}
                      <strong>{driverName(h.toDriverId)}</strong>
                    </p>
                    <small>
                      Tạo lúc {datetime(h.createdAt)} · Hết hạn{" "}
                      {datetime(h.expiresAt)}{" "}
                      {effectiveStatus === "PENDING" &&
                        `(${formatRemaining(h.expiresAt, nowMs)})`}
                    </small>
                    {effectiveStatus === "PENDING" && (
                      <CancelHandoverInline
                        handoverId={h.id}
                        onDone={refreshAll}
                      />
                    )}
                  </div>
                );
              })}
            </div>
          ) : (
            <p>Chưa có yêu cầu bàn giao nào.</p>
          )
        ) : (
          !handovers.error && <p>Đang tải danh sách bàn giao…</p>
        )}
      </section>
    </>
  );
}
