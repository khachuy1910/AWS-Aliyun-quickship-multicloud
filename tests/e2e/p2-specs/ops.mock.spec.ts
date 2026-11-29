import { test, expect, type Page } from "@playwright/test";

const SAMPLE_PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9WlRMfQAAAAASUVORK5CYII=",
  "base64",
);

async function login(page: Page, emailPrefix: string) {
  await page.goto("/login");
  await page
    .getByLabel("Email", { exact: true })
    .fill(`${emailPrefix}@demo.test`);
  await page.getByLabel("Mật khẩu").fill("quickship-demo");
  await page.getByRole("button", { name: "Đăng nhập" }).click();
}

test("QS-10 Journey J2: Điều phối phân công/đổi tài xế, tài xế lấy hàng, upload ảnh preview và hoàn tất giao trên 360px", async ({
  page,
}) => {
  // 1. Dispatcher assigns PENDING order and tests reassign
  await login(page, "dispatch");
  await expect(page).toHaveURL(/\/dispatch$/);
  await page.getByLabel("Lọc trạng thái").selectOption("PENDING");
  const trackingCode = (
    await page.locator("tbody a").first().innerText()
  ).trim();
  await page.locator("tbody a").first().click();

  await expect(
    page.getByRole("heading", { name: "Điều phối vận đơn" }),
  ).toBeVisible();
  await page
    .getByLabel("Tài xế nhận nhiệm vụ")
    .selectOption({ label: "Tài xế Lan (driver2@demo.test)" });
  await page.getByRole("button", { name: "Phân công tài xế" }).click();
  await expect(page.locator(".badge")).toHaveText("Đã phân công");

  // Reassign back to Tài xế Minh before pickup
  await page
    .getByLabel("Tài xế thay thế")
    .selectOption({ label: "Tài xế Minh (driver@demo.test)" });
  await page.getByRole("button", { name: "Đổi tài xế" }).click();
  await expect(page.getByText(/Tài xế Minh/)).toBeVisible();
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(360);

  await page.getByRole("button", { name: "Đăng xuất" }).click();

  // 2. Driver picks up, starts delivery, validates upload, handles failed upload/retry deliver
  await login(page, "driver");
  await expect(page).toHaveURL(/\/driver$/);
  const availabilityBtn = page.getByRole("button", {
    name: "Sẵn sàng nhận đơn",
  });
  await expect(availabilityBtn).toBeVisible();
  await availabilityBtn.click();
  await expect(
    page.getByRole("button", { name: "Tạm ngưng nhận đơn" }),
  ).toBeVisible();
  await expect(page.getByText(/Tạm ngưng nhận đơn/)).not.toHaveCount(0);
  await page.getByRole("button", { name: "Tạm ngưng nhận đơn" }).click();
  await expect(availabilityBtn).toBeVisible();
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(360);

  await page.getByRole("link", { name: trackingCode }).click();

  // Forbidden actions must not appear for DRIVER
  await expect(page.getByRole("button", { name: /Hủy đơn/ })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Tạo lại phiếu" })).toHaveCount(
    0,
  );

  await page.getByRole("button", { name: "Xác nhận đã lấy hàng" }).click();
  await expect(page.locator(".badge")).toHaveText("Đã lấy hàng");

  await page.getByRole("button", { name: "Bắt đầu giao hàng" }).click();
  await expect(page.locator(".badge")).toHaveText("Đang giao");

  const deliverBtn = page.getByRole("button", {
    name: "Xác nhận giao thành công",
  });
  await expect(deliverBtn).toBeDisabled();

  // Reject unsupported MIME client-side
  const fileInput = page.getByLabel("Ảnh bằng chứng giao hàng");
  await fileInput.setInputFiles({
    name: "note.txt",
    mimeType: "text/plain",
    buffer: Buffer.from("not-an-image"),
  });
  await expect(page.getByRole("alert")).toContainText("JPEG, PNG hoặc WebP");
  await expect(deliverBtn).toBeDisabled();

  // Valid PNG -> local preview -> simulated upload error first -> no fake state
  await fileInput.setInputFiles({
    name: "proof.png",
    mimeType: "image/png",
    buffer: SAMPLE_PNG,
  });
  await expect(page.getByAltText("Xem trước ảnh bằng chứng")).toBeVisible();

  let failUploadOnce = true;
  await page.route("**/api/v1/orders/*/proofs", async (route) => {
    if (route.request().method() === "POST" && failUploadOnce) {
      failUploadOnce = false;
      return route.fulfill({
        status: 503,
        contentType: "application/json",
        body: JSON.stringify({
          error: {
            code: "DEPENDENCY_UNAVAILABLE",
            message: "Kho lưu trữ OSS tạm thời gián đoạn.",
            requestId: "req-oss-down",
          },
        }),
      });
    }
    return route.continue();
  });

  await page.getByRole("button", { name: "Tải ảnh bằng chứng" }).click();
  await expect(page.getByRole("alert")).toContainText("OSS");
  await expect(deliverBtn).toBeDisabled();
  await expect(page.locator(".badge")).toHaveText("Đang giao");

  // Retry upload -> succeeds -> enables deliver button
  await page.getByRole("button", { name: "Tải ảnh bằng chứng" }).click();
  await expect(deliverBtn).toBeEnabled();

  // Retry deliver preserves Idempotency-Key
  const deliverKeys: string[] = [];
  await page.route("**/api/v1/orders/*/deliver", async (route) => {
    deliverKeys.push(route.request().headers()["idempotency-key"]);
    if (deliverKeys.length === 1) {
      return route.abort();
    }
    return route.continue();
  });

  await deliverBtn.click();
  await expect(page.getByRole("alert")).toBeVisible();
  await expect(page.locator(".badge")).toHaveText("Đang giao");

  await deliverBtn.click();
  await expect(page.locator(".badge")).toHaveText("Đã giao");
  await expect(page.getByText(/Đã giao hàng thành công/)).toBeVisible();
  expect(deliverKeys[0]).toBeTruthy();
  expect(deliverKeys[1]).toBe(deliverKeys[0]);
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(360);

  // Dispatcher verifies the delivered order and previews the uploaded proof image
  await page.getByRole("button", { name: "Đăng xuất" }).click();
  await login(page, "dispatch");
  await page.getByLabel("Lọc trạng thái").selectOption("DELIVERED");
  await page.getByRole("link", { name: trackingCode }).click();
  await page.getByRole("button", { name: "Xem ảnh" }).click();
  await expect(page.getByAltText("Ảnh xác nhận giao hàng")).toBeVisible();
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(360);
});

test("QS-10 Journey J4: Xử lý giao thất bại, refresh sau 409, cho giao lại và hoàn hàng", async ({
  page,
}) => {
  await login(page, "dispatch");
  await page.getByLabel("Lọc trạng thái").selectOption("DELIVERY_FAILED");
  const failedCode = (
    await page.locator("tbody a").first().innerText()
  ).trim();
  await page.locator("tbody a").first().click();

  // Simulate 409 conflict on first attempt -> shows conflict notice and refreshes
  let conflictOnce = true;
  await page.route("**/api/v1/orders/*/retry-delivery", async (route) => {
    if (conflictOnce) {
      conflictOnce = false;
      return route.fulfill({
        status: 409,
        contentType: "application/json",
        body: JSON.stringify({
          error: {
            code: "STATE_CONFLICT",
            message: "Trạng thái đã thay đổi.",
            requestId: "req-409",
          },
        }),
      });
    }
    return route.continue();
  });

  await page.getByRole("button", { name: "Cho giao lại" }).click();
  await page
    .getByLabel("Lý do cho giao lại")
    .fill("Khách hẹn nhận lại đầu giờ chiều");
  await page.getByRole("button", { name: "Xác nhận cho giao lại" }).click();
  await expect(page.getByRole("alert")).toContainText("Dữ liệu vừa thay đổi");
  await expect(page.locator(".badge")).toHaveText("Giao thất bại");

  // Second submit succeeds -> IN_TRANSIT
  await page.getByRole("button", { name: "Xác nhận cho giao lại" }).click();
  await expect(page.locator(".badge")).toHaveText("Đang giao");
  await page.getByRole("button", { name: "Đăng xuất" }).click();

  // Driver fails delivery again with reason
  await login(page, "driver");
  await page.getByRole("link", { name: failedCode }).click();
  await page.getByRole("button", { name: "Báo giao thất bại" }).click();
  await page
    .getByLabel("Lý do giao thất bại")
    .fill("Người nhận tắt máy không liên lạc được");
  await page.getByRole("button", { name: "Xác nhận giao thất bại" }).click();
  await expect(page.locator(".badge")).toHaveText("Giao thất bại");
  await expect(page.getByText(/Chờ điều phối xử lý/)).toBeVisible();
  await page.getByRole("button", { name: "Đăng xuất" }).click();

  // Dispatcher confirms physical return -> RETURNED
  await login(page, "dispatch");
  await page.getByLabel("Lọc trạng thái").selectOption("DELIVERY_FAILED");
  await page.getByRole("link", { name: failedCode }).click();
  await page.getByRole("button", { name: "Xác nhận hoàn hàng" }).click();
  await page
    .getByLabel("Lý do hoàn hàng")
    .fill("Đã bàn giao kiện hoàn lại cho người gửi tại kho");
  await page.getByRole("button", { name: "Xác nhận đã hoàn hàng" }).click();
  await expect(page.locator(".badge")).toHaveText("Đã hoàn hàng");
});

test("QS-12 Journey J5: Hai phiên tài xế bàn giao bằng mã 6 số 1 lần, kiểm tra hết hạn, khóa 5 lần sai và chuyển quyền", async ({
  browser,
}) => {
  const driver1Ctx = await browser.newContext({
    viewport: { width: 360, height: 800 },
  });
  const dispatchCtx = await browser.newContext({
    viewport: { width: 1024, height: 800 },
  });
  const driver2Ctx = await browser.newContext({
    viewport: { width: 360, height: 800 },
  });

  const driver1Page = await driver1Ctx.newPage();
  const dispatchPage = await dispatchCtx.newPage();
  const driver2Page = await driver2Ctx.newPage();

  // 1. Driver 1 picks up an ASSIGNED order, starts delivery, reports breakdown incident
  await login(driver1Page, "driver");
  await driver1Page.getByLabel("Trạng thái").selectOption("ASSIGNED");
  const handoverTracking = (
    await driver1Page.locator("tbody a").first().innerText()
  ).trim();
  await driver1Page.locator("tbody a").first().click();
  await driver1Page
    .getByRole("button", { name: "Xác nhận đã lấy hàng" })
    .click();
  await expect(driver1Page.locator(".badge")).toHaveText("Đã lấy hàng");

  await driver1Page.getByRole("button", { name: "Báo sự cố hỏng xe" }).click();
  await driver1Page
    .getByLabel(/Mô tả sự cố/)
    .fill("Thủng lốp xe tại ngã tư Điện Biên Phủ");
  await driver1Page.getByRole("button", { name: "Gửi báo cáo sự cố" }).click();
  await expect(driver1Page.getByText(/Đã báo sự cố/)).toBeVisible();

  // 2. Dispatcher creates a short-lived handover -> expires in 600ms
  await login(dispatchPage, "dispatch");
  await dispatchPage.getByRole("link", { name: /Sự cố & Bàn giao/ }).click();

  let shortTtlOnce = true;
  await dispatchPage.route("**/api/v1/handovers", async (route) => {
    if (route.request().method() === "POST" && shortTtlOnce) {
      shortTtlOnce = false;
      return route.continue({
        headers: {
          ...route.request().headers(),
          "x-mock-ttl-ms": "600",
        },
      });
    }
    return route.continue();
  });

  await dispatchPage
    .getByLabel("Tài xế nhận bàn giao")
    .selectOption({ label: "Tài xế Lan (driver2@demo.test)" });
  await dispatchPage
    .getByRole("button", { name: "Tạo bàn giao & cấp mã 6 số" })
    .click();
  await expect(
    dispatchPage.getByTestId("handover-one-time-code"),
  ).toBeVisible();
  await dispatchPage
    .getByRole("button", { name: "Đã lưu mã, ẩn thông báo" })
    .click();

  // Wait for short TTL to expire, then refresh Dispatcher page and create 2nd handover to test 5 wrong attempts lockout
  await dispatchPage.waitForTimeout(800);
  await dispatchPage.reload();
  await login(dispatchPage, "dispatch");
  await dispatchPage.getByRole("link", { name: /Sự cố & Bàn giao/ }).click();
  await expect(dispatchPage.getByText("Đã hết hạn")).toBeVisible();

  await dispatchPage
    .getByLabel("Tài xế nhận bàn giao")
    .selectOption({ label: "Tài xế Lan (driver2@demo.test)" });
  await dispatchPage
    .getByRole("button", { name: "Tạo bàn giao & cấp mã 6 số" })
    .click();
  const secondCode = (
    await dispatchPage.getByTestId("handover-one-time-code").innerText()
  ).trim();
  const wrongCode = secondCode === "000000" ? "999999" : "000000";

  // Driver 2 logs in and enters wrong code 5 times -> LOCKED
  await login(driver2Page, "driver2");
  await driver2Page
    .getByRole("link", { name: "Bàn giao đơn hàng", exact: true })
    .click();
  for (let attempt = 1; attempt <= 5; attempt++) {
    await driver2Page.getByLabel(/Mã xác nhận 6 chữ số/).fill(wrongCode);
    await driver2Page
      .getByRole("button", { name: "Xác nhận nhận bàn giao" })
      .click();
    if (attempt < 5) {
      await expect(driver2Page.getByRole("alert")).toContainText(
        `còn ${5 - attempt} lần thử`,
      );
    }
  }
  await expect(driver2Page.getByRole("alert")).toContainText("khóa");

  // 3. Dispatcher creates fresh 3rd handover -> Driver 2 confirms with valid code -> atomic ownership transfer
  await dispatchPage
    .getByRole("button", { name: "Đã lưu mã, ẩn thông báo" })
    .click();
  await dispatchPage.reload();
  await login(dispatchPage, "dispatch");
  await dispatchPage.getByRole("link", { name: /Sự cố & Bàn giao/ }).click();
  await expect(dispatchPage.getByText(/Đã khóa/)).toBeVisible();

  await dispatchPage
    .getByLabel("Tài xế nhận bàn giao")
    .selectOption({ label: "Tài xế Lan (driver2@demo.test)" });
  await dispatchPage
    .getByRole("button", { name: "Tạo bàn giao & cấp mã 6 số" })
    .click();
  const validCode = (
    await dispatchPage.getByTestId("handover-one-time-code").innerText()
  ).trim();
  expect(validCode).toMatch(/^[0-9]{6}$/);

  await driver2Page.reload();
  await login(driver2Page, "driver2");
  await driver2Page
    .getByRole("link", { name: "Bàn giao đơn hàng", exact: true })
    .click();
  await driver2Page.getByLabel(/Mã xác nhận 6 chữ số/).fill(validCode);
  await driver2Page
    .getByRole("button", { name: "Xác nhận nhận bàn giao" })
    .click();

  await expect(
    driver2Page.getByText(
      /Quyền phụ trách vận đơn đã chuyển sang tài khoản của bạn/,
    ),
  ).toBeVisible();

  // Driver 1 (old session still open!) tries to start delivery -> rejected and loses access
  await driver1Page.getByRole("button", { name: "Bắt đầu giao hàng" }).click();
  await expect(driver1Page.getByRole("alert").first()).toBeVisible();

  // Driver 2 opens the transferred order and continues delivery to completion
  await driver2Page
    .getByRole("link", { name: /Mở nhiệm vụ giao hàng/ })
    .click();
  await expect(driver2Page.getByText(handoverTracking)).toBeVisible();
  await expect(driver2Page.locator(".badge")).toHaveText("Đã lấy hàng");

  await driver2Page.getByRole("button", { name: "Bắt đầu giao hàng" }).click();
  await expect(driver2Page.locator(".badge")).toHaveText("Đang giao");

  await driver2Page.getByLabel("Ảnh bằng chứng giao hàng").setInputFiles({
    name: "handover-proof.png",
    mimeType: "image/png",
    buffer: SAMPLE_PNG,
  });
  await driver2Page.getByRole("button", { name: "Tải ảnh bằng chứng" }).click();
  await driver2Page
    .getByRole("button", { name: "Xác nhận giao thành công" })
    .click();
  await expect(driver2Page.locator(".badge")).toHaveText("Đã giao");

  await driver1Ctx.close();
  await dispatchCtx.close();
  await driver2Ctx.close();
});

for (const [account, workspace] of [
  ["sender", "/sender"],
  ["driver", "/driver"],
  ["dispatch", "/dispatch"],
  ["admin", "/dispatch"],
]) {
  test(`Logo mở trang chủ và giữ phiên của ${account}`, async ({ page }) => {
    await login(page, account);
    await expect(page).toHaveURL(workspace);
    const logo = page.getByRole("link", { name: "QuickShip · Trang chủ" });
    await logo.click();
    await expect(page).toHaveURL("/");
    const home = page.frameLocator('iframe[title="Trang chủ QuickShip"]');
    await expect(home.getByRole("heading", { name: "Quản lý giao hàng" })).toBeVisible();
    await expect(home.locator("a[href='/register']")).toHaveCount(0);
    await expect(home.locator("#review-open")).toHaveAttribute("href", workspace);
    await expect(home.locator(".cta a")).toHaveAttribute("href", account === "sender" ? "/sender/new" : workspace);

    await home.getByRole("tab", { name: "Bàn giao", exact: true }).click();
    await expect(home.locator("#panel-action")).toHaveAttribute("href", workspace);
    await home.locator("#panel-action").click();
    await expect(page).toHaveURL(workspace);
    await expect(page.getByRole("button", { name: "Đăng xuất" })).toBeVisible();

    await page.goBack();
    await expect(page).toHaveURL("/");
    await home.locator("#panel-action").click();
    await expect(page).toHaveURL("/track");
    await expect(page.getByRole("button", { name: "Đăng xuất" })).toBeVisible();
    await logo.click();
    await home.locator("#workspace-link").click();
    await expect(page).toHaveURL(workspace);
  });
}

test("Khách trở về trang chủ từ tra cứu để đăng ký", async ({ page }) => {
  await page.goto("/track");
  await page.getByRole("link", { name: "QuickShip · Trang chủ" }).click();
  await expect(page).toHaveURL("/");
  await page.frameLocator('iframe[title="Trang chủ QuickShip"]')
    .getByRole("link", { name: "Đăng ký gửi hàng" }).click();
  await expect(page).toHaveURL("/register");
  await expect(page.getByRole("heading", { name: "Đăng ký gửi hàng" })).toBeVisible();
});

test("Mở liên kết bàn giao sau khi đăng nhập đúng vai trò", async ({ page }) => {
  await page.goto("/driver/handovers");
  await page.getByLabel("Email", { exact: true }).fill("driver@demo.test");
  await page.getByLabel("Mật khẩu").fill("quickship-demo");
  await page.getByRole("button", { name: "Đăng nhập" }).click();
  await expect(page).toHaveURL("/driver/handovers");
});

test("Điều phối thấy sự cố mở trên trang dữ liệu tiếp theo", async ({ page }) => {
  const incident = (index: number, status: string) => ({
    id: "incident-" + index, orderId: "order-" + index, reportedBy: "driver",
    reason: "Sự cố " + index, status, createdAt: "2026-11-29T00:00:00Z"
  });
  await page.route("**/api/v1/incidents?**", route => {
    const url = new URL(route.request().url());
    const number = Number(url.searchParams.get("page"));
    const data = number === 1 ? Array.from({ length: 100 }, (_, i) => incident(i, "RESOLVED")) : [incident(101, "OPEN")];
    return route.fulfill({ json: { data, meta: { page: number, pageSize: 100, total: 101 } } });
  });
  await login(page, "dispatch");
  await page.getByRole("link", { name: /1 sự cố mở/ }).click();
  await expect(page.getByText("Lý do: Sự cố 101", { exact: true })).toBeVisible();
});
