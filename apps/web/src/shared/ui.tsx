import {
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ComponentProps,
  type ReactNode,
} from "react";
import { api, ApiError, errorText, type Envelope, type S } from "./api";
export const statusLabels: Record<S["Order"]["status"], string> = {
  PENDING: "Chờ phân công",
  ASSIGNED: "Đã phân công",
  PICKED_UP: "Đã lấy hàng",
  IN_TRANSIT: "Đang giao",
  DELIVERED: "Đã giao",
  DELIVERY_FAILED: "Giao thất bại",
  RETURNED: "Đã hoàn hàng",
  CANCELLED: "Đã hủy",
};
export const money = (v: number) => v.toLocaleString("vi-VN") + " ₫";
export const datetime = (v: string) =>
  new Date(v).toLocaleString("vi-VN", {
    timeZone: "Asia/Ho_Chi_Minh",
    dateStyle: "short",
    timeStyle: "short",
  });
export function navigate(path: string, replace = false) {
  history[replace ? "replaceState" : "pushState"](null, "", path);
  window.dispatchEvent(new Event("popstate"));
  window.scrollTo(0, 0);
}
function subscribe(fn: () => void) {
  window.addEventListener("popstate", fn);
  return () => window.removeEventListener("popstate", fn);
}
export const usePath = () =>
  useSyncExternalStore(subscribe, () => location.pathname);
export function isPlainClick(event: Pick<MouseEvent, "button" | "altKey" | "ctrlKey" | "metaKey" | "shiftKey">) {
  return event.button === 0 && !event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey;
}
export function Link({
  href,
  children,
  ...props
}: ComponentProps<"a"> & { href: string }) {
  return (
    <a
      {...props}
      href={href}
      onClick={(e) => {
        if (isPlainClick(e)) {
          e.preventDefault();
          navigate(href);
        }
      }}
    >
      {children}
    </a>
  );
}
export function Field({
  label,
  ...props
}: ComponentProps<"input"> & { label: string }) {
  return (
    <label>
      {label}
      <input {...props} />
    </label>
  );
}
export function Notice({
  message,
  retry,
}: {
  message: string;
  retry?: () => void;
}) {
  return (
    <div className="notice" role="alert">
      {message}{" "}
      {retry && (
        <button type="button" onClick={retry}>
          Thử lại
        </button>
      )}
    </div>
  );
}
export function Badge({ status }: { status: S["Order"]["status"] }) {
  return (
    <span className="badge" data-status={status}>
      {statusLabels[status]}
    </span>
  );
}
export function Timeline({ events }: { events: S["PublicEvent"][] }) {
  return events.length ? (
    <ol className="timeline">
      {events.map((e, i) => (
        <li key={i}>
          <strong>{e.message}</strong>
          <small>{datetime(e.createdAt)}</small>
        </li>
      ))}
    </ol>
  ) : (
    <p>Chưa có cập nhật.</p>
  );
}
export function Table({
  headers,
  children,
}: {
  headers: string[];
  children: ReactNode;
}) {
  return (
    <div className="table-scroll">
      <table>
        <thead>
          <tr>
            {headers.map((h) => (
              <th key={h}>{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  );
}
// One in-flight request per resource. Refresh on return to tab and abort on route changes.
export function useResource<T>(path: string, poll = false, isPublic = false, allPages = false) {
  const [tick, refresh] = useState(0);
  const [state, set] = useState<{
    path: string;
    value?: Envelope<T>;
    error?: string;
  }>({ path });
  useEffect(() => {
    let active = true,
      controller: AbortController | undefined;
    async function load() {
      if (controller || document.hidden) return;
      controller = new AbortController();
      try {
        const value = await api<T>(path, {
          signal: controller.signal,
          public: isPublic,
        });
        if (allPages && Array.isArray(value.data) && value.meta) {
          const url = new URL(path, location.origin);
          const rows = value.data;
          for (let page = 2; (page - 1) * value.meta.pageSize < value.meta.total; page++) {
            url.searchParams.set("page", String(page));
            const next = await api<unknown[]>(url.pathname + url.search, { signal: controller.signal, public: isPublic });
            rows.push(...next.data);
            if (!next.data.length) break;
          }
          value.data = [...new Map(rows.map(row => [row.id, row])).values()] as T;
        }
        if (active) set({ path, value });
      } catch (e) {
        if (active && !controller.signal.aborted)
          set((old) => ({
            path,
            value: old.path === path && !(e instanceof ApiError && [401, 403, 404].includes(e.status)) ? old.value : undefined,
            error: errorText(e),
          }));
      } finally {
        controller = undefined;
      }
    }
    void load();
    const timer = poll ? window.setInterval(load, 10000) : undefined;
    document.addEventListener("visibilitychange", load);
    return () => {
      active = false;
      controller?.abort();
      clearInterval(timer);
      document.removeEventListener("visibilitychange", load);
    };
  }, [path, poll, isPublic, allPages, tick]);
  return {
    ...(state.path === path ? state : {}),
    refresh: () => refresh((x) => x + 1),
  };
}
// Dispatch decisions and counts need every page of these related records.
export function useCollection<T extends { id: string }>(path: string) {
  return useResource<T[]>(path + "?page=1&pageSize=100", true, false, true);
}
export function useAction() {
  const [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const lock = useRef(false),
    key = useRef({ signature: "", value: "" });
  async function run(
    signature: string,
    fn: (id: string) => Promise<void>,
    onError?: (e: unknown) => void,
  ) {
    if (lock.current) return;
    if (key.current.signature !== signature)
      key.current = { signature, value: crypto.randomUUID() };
    lock.current = true;
    setBusy(true);
    setError("");
    try {
      await fn(key.current.value);
      key.current.signature = "";
    } catch (e) {
      setError(errorText(e));
      onError?.(e);
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  return { busy, error, run };
}
