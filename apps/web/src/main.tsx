import { StrictMode, useState, useEffect } from "react";
import { createRoot } from "react-dom/client";
import { Login } from "./features/auth/Login";
import { Tracking } from "./features/tracking/Tracking";
import { Orders } from "./features/sender/Orders";
import { Detail } from "./features/sender/Detail";
import { CreateOrder } from "./features/sender/CreateOrder";
import { DriverTasks } from "./features/driver/DriverTasks";
import { DriverAvailabilityToggle } from "./features/driver/DriverAvailability";
import { DriverOrderDetail } from "./features/driver/DriverOrderDetail";
import { DispatchDashboard } from "./features/dispatch/DispatchDashboard";
import { DispatchOrderDetail } from "./features/dispatch/DispatchOrderDetail";
import {
  DispatchHandoversPage,
  DriverHandoversPage,
} from "./features/handovers/Handovers";
import { setToken, syncDriverAvailability, type S } from "./shared/api";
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
    [expired, setExpired] = useState(false),
    [driverReady, setDriverReady] = useState(false),
    [togglingReady, setTogglingReady] = useState(false);
  const role = session?.user.role,
    homePath = role ? home[role] : "/login";
  function logout(expired = false) {
    if (session?.user.role === "DRIVER") {
      void syncDriverAvailability(false).catch(() => undefined);
    }
    setToken("");
    setSession(null);
    setDriverReady(false);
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
    setDriverReady(false);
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
  else if (role === "DRIVER" && path === "/driver")
    screen = <DriverTasks userId={session.user.id} ready={driverReady} />;
  else if (role === "DRIVER" && path === "/driver/handovers")
    screen = <DriverHandoversPage userId={session.user.id} />;
  else if (role === "DRIVER" && /^\/driver\/orders\/[^/]+$/.test(path))
    screen = (
      <DriverOrderDetail
        key={path}
        id={path.split("/")[3]}
        userId={session.user.id}
      />
    );
  else if (
    (role === "DISPATCHER" || role === "ADMIN") &&
    path === "/dispatch"
  )
    screen = <DispatchDashboard />;
  else if (
    (role === "DISPATCHER" || role === "ADMIN") &&
    path === "/dispatch/handovers"
  )
    screen = <DispatchHandoversPage />;
  else if (
    (role === "DISPATCHER" || role === "ADMIN") &&
    /^\/dispatch\/orders\/[^/]+$/.test(path)
  )
    screen = <DispatchOrderDetail key={path} id={path.split("/")[3]} />;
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
            {role === "DRIVER" && (
              <Link href="/driver" aria-current={path.startsWith("/driver") ? "location" : undefined}>Nhiệm vụ</Link>
            )}
            {(role === "DISPATCHER" || role === "ADMIN") && (
              <Link href="/dispatch" aria-current={path.startsWith("/dispatch") ? "location" : undefined}>Điều phối</Link>
            )}
            <Link href="/track" aria-current={isTracking ? "location" : undefined}>Tra cứu</Link>
            {role === "DRIVER" && (
              <DriverAvailabilityToggle
                ready={driverReady}
                busy={togglingReady}
                onToggle={() => {
                  if (togglingReady) return;
                  const next = !driverReady;
                  setTogglingReady(true);
                  void syncDriverAvailability(next)
                    .then((confirmed) => setDriverReady(confirmed))
                    .finally(() => setTogglingReady(false));
                }}
              />
            )}
            {session ? (
              <>
                <span className="user-identity" title={session.user.email}>
                  <strong>{session.user.displayName}</strong>
                  <span>{session.user.email}</span>
                </span>
                <button onClick={() => logout()}>Đăng xuất</button>
              </>
            ) : (
              isTracking && <Link href="/login">Đăng nhập</Link>
            )}
          </nav>
        </div>
      </header>
      <main key={session?.user.id || "guest"}>
        {import.meta.env.DEV && import.meta.env.MODE === "mock" && (
          <aside className="mock-note">
            Dữ liệu mô phỏng
            {!session &&
              !isTracking &&
              " · sender / dispatch / driver / driver2@demo.test · quickship-demo"}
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
