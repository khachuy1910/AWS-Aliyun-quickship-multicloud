import { useState } from "react";
import { api, ApiError, type S } from "../../shared/api";
import { Field, Link, Notice, useAction } from "../../shared/ui";

export function Register({ onLogin, loginHref }: {
  onLogin: (session: S["Session"]) => void;
  loginHref: string;
}) {
  const [email, setEmail] = useState("");
  const [challenge, setChallenge] = useState("");
  const [delivery, setDelivery] = useState(0);
  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const action = useAction();

  async function sendCode() {
    const response = await api<S["RegistrationChallenge"]>("/auth/register/email", {
      public: true, body: { email: email.trim() },
    });
    setChallenge(response.data.challenge);
    setCode("");
    setDelivery(n => n + 1);
  }

  return <div className="registration sheet">
    <h1>Đăng ký gửi hàng</h1>
    <form onSubmit={event => {
      event.preventDefault();
      void action.run("register", async () => {
        if (!challenge) return sendCode();
        if (new TextEncoder().encode(password).length > 72)
          throw new Error("Mật khẩu tối đa 72 byte. Vui lòng dùng mật khẩu ngắn hơn.");
        try {
          const result = await api<S["Session"]>("/auth/register", {
            public: true, body: { challenge, code, displayName: name.trim(), password },
          });
          onLogin(result.data);
        } catch (error) {
          if (error instanceof ApiError && error.status === 409)
            throw new Error("Email này đã có tài khoản. Bạn có thể đăng nhập bên dưới.", { cause: error });
          throw error;
        }
      });
    }}>
      <Field label="Email" type="email" autoComplete="email" maxLength={254} required
        value={email} readOnly={!!challenge || action.busy} onChange={event => setEmail(event.target.value)} />
      {challenge ? <>
        <p role="status">{delivery > 1 ? "Đã gửi mã mới đến" : "Đã gửi mã đến"} {email}. Mã có hiệu lực trong 15 phút.</p>
        <Field label="Mã xác minh" inputMode="numeric" pattern="[0-9]{8}" maxLength={8}
          autoComplete="one-time-code" autoFocus required value={code} onChange={e => setCode(e.target.value)} />
        <Field label="Họ và tên" autoComplete="name" required maxLength={100} value={name} onChange={e => setName(e.target.value)} />
        <Field label="Mật khẩu (từ 12 ký tự)" type="password" autoComplete="new-password" minLength={12} maxLength={72}
          required value={password} onChange={e => setPassword(e.target.value)} />
      </> : <p className="muted">QuickShip sẽ gửi mã xác minh đến email của bạn.</p>}
      {action.error && <Notice message={action.error} />}
      <button className="primary" disabled={action.busy || (!!challenge && !name.trim())}>
        {action.busy ? "Đang xử lý…" : challenge ? "Tạo tài khoản" : "Gửi mã xác minh"}
      </button>
    </form>
    {challenge && <div className="actions account-links">
      <button disabled={action.busy} onClick={() => void action.run("resend", sendCode)}>Gửi mã mới</button>
      <button disabled={action.busy} onClick={() => { setChallenge(""); setCode(""); setDelivery(0); }}>Đổi email</button>
    </div>}
    <p className="account-links">Đã có tài khoản? <Link href={loginHref}>Đăng nhập</Link></p>
  </div>;
}
