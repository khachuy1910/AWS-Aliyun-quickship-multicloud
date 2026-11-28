import { describe, expect, it } from "vitest";
import { toInternalNote } from "./delivery.service.js";

const hasLoneSurrogate = (s: string) => /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/.test(s);

describe("QS-08 toInternalNote — vừa VARCHAR(1000) utf8mb4", () => {
  it("không có ghi chú → NULL", () => {
    expect(toInternalNote([])).toBeNull();
  });

  it("gộp bằng '; ' và giữ nguyên khi đủ ngắn", () => {
    expect(toInternalNote(["proofId=abc", "Đóng 1 handover PENDING"])).toBe("proofId=abc; Đóng 1 handover PENDING");
  });

  it("cắt theo ký tự: emoji ở ranh giới 1000 không bị tách đôi", () => {
    const input = "a".repeat(999) + "😀" + "tail";
    // Cách cũ (.slice theo UTF-16) để lại nửa emoji, MySQL utf8mb4 sẽ từ chối ghi.
    expect(hasLoneSurrogate(input.slice(0, 1000))).toBe(true);

    const note = toInternalNote([input]) as string;
    expect(hasLoneSurrogate(note)).toBe(false);
    expect(Array.from(note)).toHaveLength(1000);
    expect(note.endsWith("😀")).toBe(true);
  });
});
