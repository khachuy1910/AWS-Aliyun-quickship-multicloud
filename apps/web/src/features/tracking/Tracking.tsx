import { useState } from "react";
import {
  Badge,
  Field,
  navigate,
  Notice,
  Timeline,
  useResource,
} from "../../shared/ui";
import type { S } from "../../shared/api";
const pattern = /^[A-Za-z0-9_-]{22}$/;
export function Tracking({ code = "" }: { code?: string }) {
  const [input, set] = useState(code);
  return (
    <>
      <h1>Tra cứu vận đơn</h1>
      <section>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            navigate("/track/" + input.trim());
          }}
        >
          <Field
            label="Mã vận đơn"
            value={input}
            onChange={(e) => set(e.target.value)}
            pattern="[A-Za-z0-9_\-]{22}"
            title="Mã vận đơn gồm 22 ký tự"
            required
          />
          <button className="primary">Tra cứu</button>
        </form>
      </section>
      {code &&
        (pattern.test(code) ? (
          <Result code={code} />
        ) : (
          <Notice message="Mã vận đơn cần đủ 22 ký tự." />
        ))}
    </>
  );
}
function Result({ code }: { code: string }) {
  const r = useResource<S["Tracking"]>("/tracking/" + code, true, true);
  return (
    <section aria-live="polite">
      {r.error && <Notice message={r.error} retry={r.refresh} />}
      {r.value ? (
        <>
          <Badge status={r.value.data.status} />
          <h2>Lịch sử vận chuyển</h2>
          <Timeline events={r.value.data.events} />
        </>
      ) : (
        !r.error && "Đang tra cứu…"
      )}
    </section>
  );
}
