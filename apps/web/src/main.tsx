import { StrictMode, useState, useEffect } from "react";
import { createRoot } from "react-dom/client";
import { Login } from "./features/auth/Login";
import { Tracking } from "./features/tracking/Tracking";
import { Orders } from "./features/sender/Orders";
import { Detail } from "./features/sender/Detail";
import { CreateOrder } from "./features/sender/CreateOrder";
import { setToken, type S } from "./shared/api";
import { Link, navigate, usePath } from "./shared/ui";
import "./style.css";

const home = {
  SENDER: "/sender",
  DRIVER: "/driver",
  DISPATCHER: "/dispatch",
  ADMIN: "/dispatch",
};
function App() {
  const path = usePath(),
    [session, setSession] = useState<S["Session"] | null>(null),
    [expired, setExpired] = useState(false);
  const role = session?.user.role,
    homePath = role ? home[role] : "/login";
  function logout(expired = false) {
    setToken("");
    setSession(null);
    setExpired(expired);
    navigate("/login", true);
  }
  useEffect(() => {
    function expire() {
      logout(true);
    }
    window.addEventListener("quickship:expired", expire);
    const timer = session
      ? setTimeout(expire, session.expiresIn * 1000)
      : undefined;
    return () => {
      clearTimeout(timer);
      window.removeEventListener("quickship:expired", expire);
    };
  }, [session]);
  const isTracking = path === "/track" || path.startsWith("/track/");
  useEffect(() => {
    if (path === "/" || (path === "/login" && role)) navigate(homePath, true);
    else if (!role && !isTracking && path !== "/login")
      navigate("/login", true);
  }, [path, role, homePath, isTracking]);
  function login(s: S["Session"]) {
    setToken(s.accessToken);
    setSession(s);
    setExpired(false);
    navigate(home[s.user.role], true);
  }
  let screen;
  if (isTracking) screen = <Tracking key={path} code={path.slice(7)} />;
  else if (!session || path === "/login")
    screen = (
      <>
        {expired && (
          <p role="status">Phiên đã hết hạn. Vui lòng đăng nhập lại.</p>
        )}
        <Login onLogin={login} />
      </>
    );
  else if (role === "SENDER" && path === "/sender") screen = <Orders />;
  else if (role === "SENDER" && path === "/sender/new")
    screen = <CreateOrder />;
  else if (role === "SENDER" && /^\/sender\/orders\/[^/]+$/.test(path))
    screen = <Detail key={path} id={path.split("/")[3]} />;
  else if (path === homePath)
    screen = (
      <>
        <h1>{role === "DRIVER" ? "Nhiệm vụ tài xế" : "Điều phối giao hàng"}</h1>
        <p>Màn hình vận hành đang được phát triển.</p>
      </>
    );
  else
    screen = (
      <>
        <h1>Không thể mở trang này</h1>
        <Link href={homePath}>Về trang của tôi</Link>
      </>
    );
  return (
    <>
      <header>
        <div className="bar">
          <Link href={homePath} className="brand">
            Quick<span>Ship</span>
          </Link>
          <nav aria-label="Điều hướng chính">
            {role === "SENDER" && (
              <Link href="/sender" aria-current={path.startsWith("/sender") ? "location" : undefined}>Đơn của tôi</Link>
            )}
            <Link href="/track" aria-current={isTracking ? "location" : undefined}>Tra cứu</Link>
            {session ? (
              <button onClick={() => logout()}>Đăng xuất</button>
            ) : (
              isTracking && <Link href="/login">Đăng nhập</Link>
            )}
          </nav>
        </div>
      </header>
      <main key={session?.user.id || "guest"}>
        {import.meta.env.DEV && import.meta.env.MODE === "mock" && (
          <aside className="mock-note">
            Dữ liệu mô phỏng{!session && !isTracking && " · sender@demo.test / quickship-demo"}
          </aside>
        )}
        {screen}
      </main>
    </>
  );
}
createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
