/// <reference types="vite/client" />
import type { components } from "../../../../packages/contracts/src/openapi.generated";
export type S = components["schemas"];
export type Envelope<T> = { data: T; meta?: S["PageMeta"] };
const base = (import.meta.env.VITE_API_BASE_URL || "/api/v1").replace(
  /\/$/,
  "",
);
let bearer = "";
export function setToken(value: string) {
  bearer = value;
}
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}
export async function api<T>(
  path: string,
  options: {
    body?: unknown;
    method?: "POST";
    key?: string;
    signal?: AbortSignal;
    public?: boolean;
  } = {},
): Promise<Envelope<T>> {
  const token = options.public ? "" : bearer;
  const headers = new Headers();
  if (token) headers.set("Authorization", "Bearer " + token);
  if (options.key) headers.set("Idempotency-Key", options.key);
  if (options.body !== undefined)
    headers.set("Content-Type", "application/json");
  const response = await fetch(base + path, {
    method: options.method ?? (options.body === undefined ? "GET" : "POST"),
    headers,
    signal: options.signal,
    body: JSON.stringify(options.body),
    cache: "no-store",
  });
  const json = await response.json().catch(() => null);
  if (!response.ok) {
    if (
      token &&
      token === bearer &&
      (response.status === 401 || json?.error?.code === "ACCOUNT_DISABLED")
    )
      window.dispatchEvent(new Event("quickship:expired"));
    throw new ApiError(
      response.status,
      json?.error?.code || "",
      json?.error?.message ||
        "Không thể xử lý yêu cầu (" + response.status + ").",
    );
  }
  if (!json || !("data" in json))
    throw new Error("API trả về dữ liệu không đúng định dạng.");
  return json;
}
export const errorText = (e: unknown) =>
  e instanceof ApiError && e.status === 409
    ? "Dữ liệu vừa thay đổi. Vui lòng kiểm tra lại."
    : e instanceof TypeError
      ? "Không kết nối được máy chủ. Vui lòng thử lại."
      : e instanceof Error
        ? e.message
        : "Yêu cầu chưa thành công.";
export async function syncDriverAvailability(ready: boolean): Promise<boolean> {
  const token = bearer;
  if (!token) return ready;
  try {
    const response = await fetch(base + "/drivers/me/availability", {
      method: "POST",
      headers: {
        Authorization: "Bearer " + token,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ ready }),
      cache: "no-store",
    });
    if (response.status === 404) {
      // Backend baseline M0/M1 chưa cài endpoint mở rộng thì giữ trạng thái phía UI
      return ready;
    }
    const json = await response.json().catch(() => null);
    if (!response.ok) {
      if (
        token === bearer &&
        (response.status === 401 || json?.error?.code === "ACCOUNT_DISABLED")
      )
        window.dispatchEvent(new Event("quickship:expired"));
      throw new ApiError(
        response.status,
        json?.error?.code || "",
        json?.error?.message || "Không thể cập nhật trạng thái nhận đơn.",
      );
    }
    return Boolean(json?.data?.ready);
  } catch (e) {
    if (e instanceof ApiError) throw e;
    return ready;
  }
}
export async function uploadProof(
  orderId: string,
  file: File,
  signal?: AbortSignal,
): Promise<Envelope<S["Proof"]>> {
  const token = bearer;
  const headers = new Headers();
  if (token) headers.set("Authorization", "Bearer " + token);
  const form = new FormData();
  form.append("file", file);
  const response = await fetch(
    base + "/orders/" + encodeURIComponent(orderId) + "/proofs",
    {
      method: "POST",
      headers,
      body: form,
      signal,
      cache: "no-store",
    },
  );
  const json = await response.json().catch(() => null);
  if (!response.ok) {
    if (
      token &&
      token === bearer &&
      (response.status === 401 || json?.error?.code === "ACCOUNT_DISABLED")
    )
      window.dispatchEvent(new Event("quickship:expired"));
    throw new ApiError(
      response.status,
      json?.error?.code || "",
      json?.error?.message ||
        "Không thể tải ảnh bằng chứng (" + response.status + ").",
    );
  }
  if (!json || !("data" in json))
    throw new Error("API trả về dữ liệu không đúng định dạng.");
  return json;
}
export async function proofImage(id: string, signal: AbortSignal) {
  const token = bearer;
  const response = await fetch(
    base + "/proofs/" + encodeURIComponent(id) + "/content",
    {
      headers: { Authorization: "Bearer " + token },
      cache: "no-store",
      signal,
    },
  );
  if (response.status === 401 && token === bearer)
    window.dispatchEvent(new Event("quickship:expired"));
  if (!response.ok) throw new Error("Không tải được ảnh xác nhận.");
  const blob = await response.blob();
  if (!["image/jpeg", "image/webp", "image/png"].includes(blob.type))
    throw new Error("Định dạng ảnh không hợp lệ.");
  return blob;
}
export function download(link: S["Download"]) {
  const target = new URL(link.url, location.origin);
  if (
    !(
      target.protocol === "https:" ||
      (target.protocol === "http:" && target.origin === location.origin)
    )
  )
    throw new Error("Địa chỉ tải file không hợp lệ.");
  const a = document.createElement("a");
  a.href = target.href;
  a.target = "_blank";
  a.rel = "noopener noreferrer";
  a.click();
}
