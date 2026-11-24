import { useState } from "react";
import { api, type S } from "../../shared/api";
import { Field, Notice, useAction } from "../../shared/ui";
export function Login({
  onLogin,
}: {
  onLogin: (session: S["Session"]) => void;
}) {
  const [email, setEmail] = useState(""),
    [password, setPassword] = useState("");
  const action = useAction();
  return (
    <div className="login">
      <h1>Đăng nhập</h1>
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
      </section>
    </div>
  );
}
