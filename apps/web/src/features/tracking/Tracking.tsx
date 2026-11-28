import { SeascapeHeading } from "../../shared/SeascapeHeading";
import { useState } from "react";
import { Badge, datetime, Field, navigate, Notice, Timeline, useResource } from "../../shared/ui";
import type { S } from "../../shared/api";

const pattern = /^[A-Za-z0-9_-]{22}$/;
export function Tracking({ code = "" }: { code?: string }) {
  const [input, setInput] = useState(code);
  const [invalid, setInvalid] = useState(false);
  return <div className="tracking-page">
    <SeascapeHeading scene="lighthouse" title="Tra cứu vận đơn" />
    <section className="sheet">
      <form className="lookup-form" onSubmit={e => {
        e.preventDefault();
        const value = input.trim();
        setInvalid(!pattern.test(value));
        if (pattern.test(value)) navigate("/track/" + value);
      }}>
        <Field label="Mã vận đơn" placeholder="Nhập mã gồm 22 ký tự" autoCapitalize="none" spellCheck={false}
          required value={input} onChange={e => { setInput(e.target.value); setInvalid(false); }} />
        <button className="primary">Tra cứu</button>
      </form>
      {(invalid || (code && !pattern.test(code))) && <Notice message="Mã vận đơn cần đủ 22 ký tự hợp lệ." />}
    </section>
    {pattern.test(code) && <Result code={code} />}
  </div>;
}
function Result({ code }: { code: string }) {
  const result = useResource<S["Tracking"]>("/tracking/" + code, true, true);
  const data = result.value?.data;
  const latest = data?.events.at(-1);
  return <section className="sheet tracking-result" aria-live="polite">
    {result.error && <Notice message={result.error} retry={result.refresh} />}
    {data ? <>
      <div className="section-head"><h2>Trạng thái hiện tại</h2><Badge status={data.status} /></div>
      <p className="tracking-code">{data.trackingCode}</p>
      {latest && <small>Cập nhật lúc {datetime(latest.createdAt)}</small>}
      <h3>Lịch sử vận chuyển</h3>
      <Timeline events={data.events.slice().reverse()} />
    </> : !result.error && <p>Đang tra cứu…</p>}
  </section>;
}
