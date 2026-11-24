import { useEffect, useState } from "react";
import { api, errorText, type S } from "../../shared/api";
import {
  Field,
  Link,
  money,
  navigate,
  Notice,
  useAction,
} from "../../shared/ui";

function Contact({ pickup }: { pickup: boolean }) {
  return (
    <fieldset>
      <legend>{pickup ? "Điểm lấy hàng" : "Điểm giao hàng"}</legend>
      <Field
        label={pickup ? "Tên người gửi" : "Tên người nhận"}
        name={pickup ? "pickupContactName" : "recipientName"}
        required
        maxLength={100}
      />
      <Field
        label={pickup ? "Điện thoại người gửi" : "Điện thoại người nhận"}
        type="tel"
        name={pickup ? "pickupPhone" : "recipientPhone"}
        required
        pattern={"\\+?[0-9]{8,15}"}
        title="8–15 chữ số, có thể bắt đầu bằng dấu +"
      />
      <Field
        label={pickup ? "Địa chỉ lấy hàng" : "Địa chỉ giao hàng"}
        name={pickup ? "pickupAddress" : "deliveryAddress"}
        required
        maxLength={500}
      />
    </fieldset>
  );
}
export function CreateOrder() {
  const [weight, setWeight] = useState(""),
    [attempt, retry] = useState(0);
  const [quote, setQuote] = useState<{
    grams: number;
    fee?: number;
    error?: string;
  }>();
  const grams = Number(weight),
    action = useAction();
  useEffect(() => {
    if (!Number.isInteger(grams) || grams < 1 || grams > 30000) return;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const result = await api<S["Quote"]>("/orders/quote", {
          body: { weightGram: grams },
          signal: controller.signal,
        });
        if (!controller.signal.aborted)
          setQuote({ grams, fee: result.data.feeVnd });
      } catch (e) {
        if (!controller.signal.aborted)
          setQuote({ grams, error: errorText(e) });
      }
    }, 250);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [grams, attempt]);
  const price = quote?.grams === grams ? quote : undefined;
  return (
    <>
      <Link href="/sender">← Đơn của tôi</Link>
      <h1>Tạo đơn hàng</h1>
      <section>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (price?.fee === undefined) return;
            const data = new FormData(e.currentTarget);
            const get = (k: string) => String(data.get(k) || "").trim();
            const body: S["CreateOrderRequest"] = {
              pickupContactName: get("pickupContactName"),
              pickupPhone: get("pickupPhone"),
              pickupAddress: get("pickupAddress"),
              recipientName: get("recipientName"),
              recipientPhone: get("recipientPhone"),
              deliveryAddress: get("deliveryAddress"),
              weightGram: grams,
              ...(get("note") ? { note: get("note") } : {}),
            };
            void action.run(JSON.stringify(body), async (key) => {
              if (Object.values(body).includes(""))
                throw new Error("Vui lòng điền đủ thông tin liên hệ.");
              const { data: order } = await api<S["Order"]>("/orders", {
                body,
                key,
              });
              navigate("/sender/orders/" + order.id);
            });
          }}
        >
          <div className="columns">
            <Contact pickup />
            <Contact pickup={false} />
          </div>
          <Field
            label="Khối lượng (gram)"
            type="number"
            min={1}
            max={30000}
            step={1}
            required
            value={weight}
            onChange={(e) => setWeight(e.target.value)}
          />
          <label>
            Ghi chú (tùy chọn)
            <textarea name="note" maxLength={1000} rows={2} />
          </label>
          <div className="summary" aria-live="polite">
            <span>Phí giao dự kiến</span>
            <strong>{price?.fee !== undefined ? money(price.fee) : "—"}</strong>
          </div>
          {price?.error && (
            <Notice message={price.error} retry={() => retry((x) => x + 1)} />
          )}
          {action.error && <Notice message={action.error} />}
          <button
            className="primary"
            disabled={action.busy || price?.fee === undefined}
          >
            {action.busy ? "Đang tạo đơn…" : "Xác nhận tạo đơn"}
          </button>
        </form>
      </section>
    </>
  );
}
