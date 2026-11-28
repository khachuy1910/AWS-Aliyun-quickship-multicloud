import { useEffect, useRef, useState } from "react";
import "./login.css";
import { api, type S } from "../../shared/api";
import { Field, Link, Notice, useAction } from "../../shared/ui";
export function Login({
  onLogin, expired = false, registerHref,
}: {
  onLogin: (session: S["Session"]) => void;
  expired?: boolean;
  registerHref: string;
}) {
  const [email, setEmail] = useState(""),
    [password, setPassword] = useState("");
  const action = useAction();
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const modal = dialog.current;
    modal?.showModal();
    return () => modal?.close();
  }, []);
  return (
    <div className="workspace-login">
      <iframe className="login-scenery" title="QuickShip" src="/landing.html" sandbox="allow-same-origin" aria-hidden="true" tabIndex={-1} />
      <dialog ref={dialog} className="login-modal" aria-labelledby="login-title"
        onCancel={e => { e.preventDefault(); window.location.assign("/"); }}>
      <div className="login-top"><span>QuickShip Workspace</span><a href="/" aria-label="Đóng và về trang chủ">×</a></div>
      <h1 id="login-title">Đăng nhập</h1>
      {expired && <p role="status">Phiên đã hết hạn. Vui lòng đăng nhập lại.</p>}
      <section>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void action.run("login", async () =>
              onLogin(
                (
                  await api<S["Session"]>("/auth/login", {
                    public: true,
                    body: { email: email.trim(), password },
                  })
                ).data,
              ),
            );
          }}
        >
          <Field
            label="Email"
            type="email"
            autoComplete="username"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
          <Field
            label="Mật khẩu"
            type="password"
            autoComplete="current-password"
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
          {action.error && <Notice message={action.error} />}
          <button disabled={action.busy} className="primary">
            {action.busy ? "Đang đăng nhập…" : "Đăng nhập"}
          </button>
        </form>
        <p className="account-links">Chưa có tài khoản? <Link href={registerHref}>Đăng ký gửi hàng</Link></p>
      </section>
      </dialog>
    </div>
  );
}
