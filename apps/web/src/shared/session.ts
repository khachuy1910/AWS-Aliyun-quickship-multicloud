import type { S } from "./api";

export type TabSession = S["Session"] & { expiresAt: number };
const key = "quickship.session.v1";

export function saveSession(session: TabSession | null) {
  try {
    if (session) sessionStorage.setItem(key, JSON.stringify(session));
    else sessionStorage.removeItem(key);
  } catch {
    // With storage disabled, the current tab still works until it is reloaded.
  }
}

export function restoreSession(): TabSession | null {
  try {
    const value = JSON.parse(sessionStorage.getItem(key) ?? "null");
    if (value && typeof value.accessToken === "string" && value.accessToken &&
        Number.isFinite(value.expiresAt) && value.expiresAt > Date.now() &&
        typeof value.user?.id === "string" && value.user.isActive === true &&
        ["SENDER", "DRIVER", "DISPATCHER", "ADMIN"].includes(value.user.role)) {
      return value;
    }
  } catch {
    // Ignore a corrupted or unavailable tab session.
  }
  saveSession(null);
  return null;
}
