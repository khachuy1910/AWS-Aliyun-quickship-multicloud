import { StrictMode, useState, useEffect } from "react";
import { createRoot } from "react-dom/client";
import { HomePage } from "./features/HomePage";
import { Register } from "./features/auth/Register";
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
import { setToken, type S } from "./shared/api";
import { restoreSession, saveSession, type TabSession } from "./shared/session";
import { Link, navigate, usePath } from "./shared/ui";
import "./style.css";
import "./sender.css";

const home = {
  SENDER: "/sender",
  DRIVER: "/driver",
  DISPATCHER: "/dispatch",
  ADMIN: "/dispatch",
};
const dispatchTarget = /^\/dispatch(?:\/handovers|\/orders\/[\w-]+)?$/;
const workspaceRoutes = {
  SENDER: /^\/sender(?:\/new|\/orders\/[\w-]+)?$/,
  DRIVER: /^\/driver(?:\/handovers|\/orders\/[\w-]+)?$/,
  DISPATCHER: dispatchTarget,
  ADMIN: dispatchTarget,
};
const isWorkspaceRoute = (path: string) => Object.values(workspaceRoutes).some(route => route.test(path));
const initialSession = restoreSession();
setToken(initialSession?.accessToken ?? "");

function App() {
  const path = usePath(),
    [session, setSession] = useState<TabSession | null>(initialSession),
    [expired, setExpired] = useState(false),
    [driverReady, setDriverReady] = useState(true);
  const role = session?.user.role,
    homePath = role ? home[role] : "/login";
  function logout(expired = false) {
    saveSession(null);
    setToken("");
    setSession(null);
    setDriverReady(true);
    setExpired(expired);
    if (!expired || !(location.pathname === "/" || /^\/track(?:\/|$)/.test(location.pathname))) navigate("/login", true);
  }
  useEffect(() => {
    function expire() {
      logout(true);
    }
    window.addEventListener("quickship:expired", expire);
    const timer = session
      ? setTimeout(expire, Math.max(0, session.expiresAt - Date.now()))
      : undefined;
    return () => {
      clearTimeout(timer);
      window.removeEventListener("quickship:expired", expire);
    };
  }, [session]);
  const isTracking = path === "/track" || path.startsWith("/track/");
  const registering = path === "/register";
  const authPage = registering || path === "/login";
  const next = new URLSearchParams(location.search).get("next") || "";
  const authQuery = isWorkspaceRoute(next) ? "?next=" + encodeURIComponent(next) : "";
  useEffect(() => {
    if (authPage && role) navigate(homePath, true);
    else if (path !== "/" && !role && !isTracking && !authPage) {
      const destination = isWorkspaceRoute(path) && !Object.values(home).includes(path) ? "?next=" + encodeURIComponent(path) : "";
      navigate("/login" + destination, true);
    }
  }, [path, role, homePath, isTracking, authPage]);
  function login(s: S["Session"]) {
    setToken(s.accessToken);
    const nextSession = { ...s, expiresAt: Date.now() + s.expiresIn * 1000 };
    saveSession(nextSession);
    setSession(nextSession);
    setDriverReady(true);
    setExpired(false);
    navigate(workspaceRoutes[s.user.role].test(next) ? next : home[s.user.role], true);
  }
  if (path === "/") return <HomePage key={homePath} workspace={role ? homePath : undefined} />;
  let screen;
  if (isTracking) screen = <Tracking key={path} code={path.slice(7)} />;
  else if (registering && !session) screen = <Register onLogin={login} loginHref={"/login" + authQuery} />;
  else if (!session || path === "/login")
    screen = (
      <Login onLogin={login} expired={expired} registerHref={"/register" + authQuery} />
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
  const brand = <><svg aria-hidden="true" width="29" height="26" viewBox="0 0 38 34"><path fill="currentColor" d="M3 21 18 3l-2 16zm16-2 2-18 12 18zM1 23h36l-8 7H7zm6 9h21l-2 2H9z" /></svg>QuickShip</>;
  return (
    <div className={isTracking || registering || role === "SENDER" ? "ocean-app sender-app" : "ocean-app"}
      data-panorama={isTracking ? "lighthouse" : session && path.startsWith("/dispatch") ? "harbor" : undefined}>
      <header>
        <div className="bar">
          <Link href="/" className="brand" aria-label="QuickShip · Trang chủ">{brand}</Link>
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
                onToggle={() => setDriverReady((r) => !r)}
              />
            )}
            {session ? (
              <button onClick={() => logout()}>Đăng xuất</button>
            ) : (
              isTracking && <><Link href="/register">Đăng ký gửi hàng</Link><Link href="/login">Đăng nhập</Link></>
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
    </div>
  );
}
createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
