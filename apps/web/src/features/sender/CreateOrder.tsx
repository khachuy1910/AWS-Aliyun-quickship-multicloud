import { SeascapeHeading } from "../../shared/SeascapeHeading";
import { useEffect, useRef, useState } from "react";
import { api, errorText, type S } from "../../shared/api";
import { Field, Link, money, navigate, Notice, useAction } from "../../shared/ui";

const steps = ["Lấy hàng", "Giao hàng & kiện hàng", "Kiểm tra"];
const initial = { pickupContactName: "", pickupPhone: "", pickupAddress: "", recipientName: "", recipientPhone: "", deliveryAddress: "", note: "" };
type Draft = typeof initial;

export function CreateOrder() {
  const [step, setStep] = useState(0);
  const [draft, setDraft] = useState(initial);
  const [weight, setWeight] = useState("");
  const [attempt, retry] = useState(0);
  const [quote, setQuote] = useState<{ grams: number; fee?: number; error?: string }>();
  const heading = useRef<HTMLHeadingElement>(null);
  const grams = Number(weight);
  const action = useAction();
  const price = quote?.grams === grams ? quote : undefined;
  useEffect(() => { heading.current?.focus({ preventScroll: true }); }, [step]);
  useEffect(() => {
    if (!Number.isInteger(grams) || grams < 1 || grams > 30000) return;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const result = await api<S["Quote"]>("/orders/quote", { body: { weightGram: grams }, signal: controller.signal });
        if (!controller.signal.aborted) setQuote({ grams, fee: result.data.feeVnd });
      } catch (error) {
        if (!controller.signal.aborted) setQuote({ grams, error: errorText(error) });
      }
    }, 250);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [grams, attempt]);

  function field(key: keyof Draft, label: string, type: "name" | "tel" | "address") {
    return <Field key={key} label={label} name={key} value={draft[key]} required type={type === "tel" ? "tel" : "text"}
      maxLength={type === "address" ? 500 : type === "tel" ? 16 : 100}
      pattern={type === "tel" ? "\\+?[0-9]{8,15}" : ".*\\S.*"}
      title={type === "tel" ? "8–15 chữ số, có thể bắt đầu bằng dấu +" : "Vui lòng nhập nội dung"}
      onChange={e => setDraft({ ...draft, [key]: e.target.value })} />;
  }

  return <div className="task-page">
    <Link href="/sender">← Đơn của tôi</Link>
    <SeascapeHeading scene="swell" title="Tạo đơn hàng" />
    <ol className="stepper" aria-label="Các bước tạo đơn">{steps.map((label, i) =>
      <li key={label} aria-current={step === i ? "step" : undefined} data-complete={step > i}>
        <span>{i + 1}</span>{label}</li>)}</ol>
    <section className="sheet">
      <h2 ref={heading} tabIndex={-1}>{["Thông tin lấy hàng", "Thông tin giao hàng", "Kiểm tra đơn hàng"][step]}</h2>
      <form onSubmit={event => {
        event.preventDefault();
        if (step === 0 || (step === 1 && price?.fee !== undefined)) { setStep(step + 1); return; }
        if (step !== 2 || price?.fee === undefined) return;
        const body: S["CreateOrderRequest"] = {
          pickupContactName: draft.pickupContactName.trim(), pickupPhone: draft.pickupPhone, pickupAddress: draft.pickupAddress.trim(),
          recipientName: draft.recipientName.trim(), recipientPhone: draft.recipientPhone, deliveryAddress: draft.deliveryAddress.trim(),
          weightGram: grams, ...(draft.note.trim() && { note: draft.note.trim() }),
        };
        void action.run(JSON.stringify(body), async key => {
          const { data } = await api<S["Order"]>("/orders", { body, key });
          navigate("/sender/orders/" + data.id);
        });
      }}>
        {step === 0 && <>
          <div className="columns">{field("pickupContactName", "Tên người gửi", "name")}{field("pickupPhone", "Điện thoại người gửi", "tel")}</div>
          {field("pickupAddress", "Địa chỉ lấy hàng", "address")}
        </>}
        {step === 1 && <>
          <div className="columns">{field("recipientName", "Tên người nhận", "name")}{field("recipientPhone", "Điện thoại người nhận", "tel")}</div>
          {field("deliveryAddress", "Địa chỉ giao hàng", "address")}
          <Field label="Khối lượng (gram)" type="number" min={1} max={30000} step={1} required value={weight} onChange={e => setWeight(e.target.value)} />
          <label>Ghi chú (tùy chọn)<textarea value={draft.note} onChange={e => setDraft({ ...draft, note: e.target.value })} maxLength={1000} rows={2} /></label>
        </>}
        {step === 2 && <>
          <div className="columns review-contacts"><div><h3>Người gửi</h3><strong>{draft.pickupContactName}</strong><p>{draft.pickupPhone}</p><p>{draft.pickupAddress}</p></div>
            <div><h3>Người nhận</h3><strong>{draft.recipientName}</strong><p>{draft.recipientPhone}</p><p>{draft.deliveryAddress}</p></div></div>
          <p>Khối lượng · {grams.toLocaleString("vi-VN")} g</p>
          {draft.note && <p>Ghi chú · {draft.note}</p>}
        </>}
        {step > 0 && <div className="summary" aria-live="polite"><span>Phí giao dự kiến</span><strong>{price?.fee !== undefined ? money(price.fee) : "—"}</strong></div>}
        {price?.error && <Notice message={price.error} retry={() => retry(x => x + 1)} />}
        {action.error && <Notice message={action.error} />}
        <div className="actions wizard-actions">
          {step > 0 && <button type="button" disabled={action.busy} onClick={() => setStep(step - 1)}>Quay lại</button>}
          <button className="primary" disabled={action.busy || (step > 0 && price?.fee === undefined)}>
            {step === 0 ? "Tiếp tục" : step === 1 ? "Kiểm tra đơn" : action.busy ? "Đang tạo đơn…" : "Xác nhận tạo đơn"}
          </button>
        </div>
      </form>
    </section>
  </div>;
}
