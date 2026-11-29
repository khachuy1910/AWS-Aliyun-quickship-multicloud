import { test, expect, type Page } from "@playwright/test";
async function login(page: Page, name = "sender") {
  await page.goto("/login");
  await page.getByLabel("Email", { exact: true }).fill(name + "@demo.test");
  await page.getByLabel("Mật khẩu").fill("quickship-demo");
  await page.getByRole("button", { name: "Đăng nhập" }).click();
}
test("Tạo đơn trên màn hình 360px, retry giữ key, hủy và tra cứu công khai", async ({
  page,
}) => {
  await login(page);
  await page.getByRole("link", { name: "+ Tạo đơn hàng" }).click();
  await page.getByLabel("Tên người gửi").fill("Người gửi kiểm thử");
  await page.getByLabel("Điện thoại người gửi").fill("0900000003");
  await page.getByLabel("Địa chỉ lấy hàng").fill("12 Phố Mẫu");
  await page.getByRole("button", { name: "Tiếp tục" }).click();
  await page.getByLabel("Tên người nhận").fill("Người nhận kiểm thử");
  await page.getByLabel("Điện thoại người nhận").fill("0900000004");
  await page.getByLabel("Địa chỉ giao hàng").fill("16 Phố Mẫu");
  await page.getByLabel("Khối lượng").fill("1001");
  await expect(page.getByText(/25.000 ₫/)).toBeVisible();
  await page.getByRole("button", { name: "Kiểm tra đơn" }).click();
  const keys: string[] = [];
  await page.route("**/api/v1/orders", async (route) => {
    if (route.request().method() !== "POST") return route.continue();
    keys.push(route.request().headers()["idempotency-key"]);
    if (keys.length === 1) {
      await route.fetch();
      await route.abort();
    } else await route.continue();
  });
  await page.getByRole("button", { name: "Xác nhận tạo đơn" }).click();
  await expect(page.getByRole("alert")).toBeVisible();
  await page.getByRole("button", { name: "Xác nhận tạo đơn" }).click();
  await expect(
    page.getByRole("heading", { name: "Chi tiết vận đơn" }),
  ).toBeVisible();
  expect(keys[0]).toBeTruthy();
  expect(keys[1]).toBe(keys[0]);
  const tracking = await page
    .getByRole("link", { name: /Mở trang tra cứu/ })
    .getAttribute("href");
  await page.getByRole("button", { name: "Tạo lại phiếu" }).click();
  await expect(page.getByRole("button", { name: "Tải phiếu PDF" })).toBeVisible(
    { timeout: 15000 },
  );
  const docRequest = page.waitForResponse((r) =>
    r.url().endsWith("/document/download"),
  );
  await page.getByRole("button", { name: "Tải phiếu PDF" }).click();
  expect((await docRequest).status()).toBe(200);
  await page.getByRole("button", { name: "Hủy đơn hàng" }).click();
  await page.getByLabel("Lý do hủy").fill("Đổi kế hoạch");
  await page.getByRole("button", { name: "Xác nhận hủy" }).click();
  await expect(page.locator(".badge")).toHaveText("Đã hủy");
  await page.getByRole("button", { name: "Đăng xuất" }).click();
  await page.goto(tracking!);
  await expect(page.locator(".badge")).toHaveText("Đã hủy");
  await expect(page.getByText("0900000004")).toHaveCount(0);
  await expect(page.getByText("16 Phố Mẫu")).toHaveCount(0);
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(360);
});
test("Ảnh giao thành công và trang tra cứu có xử lý mã thiếu/sai", async ({
  page,
}) => {
  await login(page);
  await page.getByLabel("Trạng thái").selectOption("DELIVERED");
  await page.locator("tbody a").first().click();
  await page.getByRole("button", { name: "Xem ảnh" }).click();
  await expect(page.getByAltText("Ảnh xác nhận giao hàng")).toBeVisible();
  const proof = page.waitForResponse(
    (r) => r.url().includes("/proofs/") && r.url().endsWith("/download"),
  );
  await page.getByRole("button", { name: /Tải ảnh/ }).click();
  expect((await proof).status()).toBe(200);
  await page.goto("/track/short");
  await expect(page.getByRole("alert")).toContainText("22");
  await page.getByLabel("Mã vận đơn").fill("x".repeat(22));
  await page.getByRole("button", { name: "Tra cứu" }).click();
  await expect(page.getByRole("alert")).toContainText("Không tìm thấy");
});
test("Quyền tài xế và giữ phiên sau khi tải lại và đăng xuất", async ({ page }) => {
  await login(page, "driver");
  await expect(page).toHaveURL(/\/driver$/);
  await page.evaluate(() => {
    history.pushState(null, "", "/sender");
    dispatchEvent(new Event("popstate"));
  });
  await expect(
    page.getByRole("heading", { name: "Không thể mở trang này" }),
  ).toBeVisible();
  await page.reload();
  await expect(page.getByRole("heading", { name: "Không thể mở trang này" })).toBeVisible();
  await page.getByRole("link", { name: "Về trang của tôi" }).click();
  await expect(page).toHaveURL(/\/driver$/);
  await page.getByRole("button", { name: "Đăng xuất" }).click();
  await page.goto("/driver");
  await expect(page).toHaveURL(/\/login$/);
});
