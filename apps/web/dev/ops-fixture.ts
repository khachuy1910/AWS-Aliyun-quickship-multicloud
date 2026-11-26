// Local UI fixture for vite --mode mock; never mounted in a production build.
import type { Plugin } from "vite";
import { randomBytes, randomInt, randomUUID } from "node:crypto";
import type { components } from "../../../packages/contracts/src/openapi.generated";

type S = components["schemas"];

const SAMPLE_PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9WlRMfQAAAAASUVORK5CYII=",
  "base64",
);

function hasValidImageMagic(buf: Buffer, mime: string) {
  if (mime === "image/png") {
    return (
      buf.length >= 8 &&
      buf[0] === 0x89 &&
      buf[1] === 0x50 &&
      buf[2] === 0x4e &&
      buf[3] === 0x47
    );
  }
  if (mime === "image/jpeg") {
    return buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
  }
  if (mime === "image/webp") {
    return (
      buf.length >= 12 &&
      buf.subarray(0, 4).toString("ascii") === "RIFF" &&
      buf.subarray(8, 12).toString("ascii") === "WEBP"
    );
  }
  return false;
}

function buildMockPdf() {
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Count 1 /Kids [3 0 R] >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 250 100] /Resources << /Font << /F 4 0 R >> >> /Contents 5 0 R >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
  ];
  const content = "BT /F 14 Tf 18 50 Td (QuickShip - MOCK PDF) Tj ET";
  objects.push(
    `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
  );
  let pdf = "%PDF-1.4\n";
  const offsets = [0];
  objects.forEach((o, i) => {
    offsets.push(pdf.length);
    pdf += `${i + 1} 0 obj\n${o}\nendobj\n`;
  });
  const xref = pdf.length;
  pdf +=
    "xref\n0 6\n0000000000 65535 f \n" +
    offsets
      .slice(1)
      .map((o) => String(o).padStart(10, "0") + " 00000 n \n")
      .join("") +
    `trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return pdf;
}

export function opsFixture(): Plugin {
  const now = () => new Date().toISOString();

  const usersByEmail = new Map<string, S["User"]>([
    [
      "sender@demo.test",
      {
        id: randomUUID(),
        email: "sender@demo.test",
        displayName: "Người gửi mẫu",
        role: "SENDER",
        isActive: true,
      },
    ],
    [
      "sender2@demo.test",
      {
        id: randomUUID(),
        email: "sender2@demo.test",
        displayName: "Cửa hàng Minh Khai",
        role: "SENDER",
        isActive: true,
      },
    ],
    [
      "dispatch@demo.test",
      {
        id: randomUUID(),
        email: "dispatch@demo.test",
        displayName: "Điều phối viên Hà",
        role: "DISPATCHER",
        isActive: true,
      },
    ],
    [
      "admin@demo.test",
      {
        id: randomUUID(),
        email: "admin@demo.test",
        displayName: "Quản trị viên",
        role: "ADMIN",
        isActive: true,
      },
    ],
    [
      "driver@demo.test",
      {
        id: randomUUID(),
        email: "driver@demo.test",
        displayName: "Tài xế Minh",
        role: "DRIVER",
        isActive: true,
      },
    ],
    [
      "driver2@demo.test",
      {
        id: randomUUID(),
        email: "driver2@demo.test",
        displayName: "Tài xế Lan",
        role: "DRIVER",
        isActive: true,
      },
    ],
    [
      "driver3@demo.test",
      {
        id: randomUUID(),
        email: "driver3@demo.test",
        displayName: "Tài xế Hùng",
        role: "DRIVER",
        isActive: true,
      },
    ],
  ]);

  const sender1 = usersByEmail.get("sender@demo.test")!;
  const sender2 = usersByEmail.get("sender2@demo.test")!;
  const driver1 = usersByEmail.get("driver@demo.test")!;

  const orders: S["Order"][] = [];
  const events = new Map<string, S["PublicEvent"][]>();
  const jobs = new Map<string, S["DocumentJob"]>();
  const proofsByOrder = new Map<string, S["Proof"][]>();
  const proofFiles = new Map<string, { mimeType: string; bytes: Buffer }>();
  const incidents: S["Incident"][] = [];
  const handovers: Array<{
    record: S["Handover"];
    code: string;
    attempts: number;
  }> = [];
  const tokens = new Map<string, S["User"]>();
  const readyDriverIds = new Set<string>();
  const idempotency = new Map<
    string,
    { rawBody: string; status: number; payload: unknown }
  >();

  function feeFor(weightGram: number) {
    return 20000 + Math.max(0, Math.ceil(weightGram / 1000) - 1) * 5000;
  }

  function addEvent(
    orderId: string,
    type: string,
    status: S["Order"]["status"],
    message: string,
  ) {
    const list = events.get(orderId) || [];
    list.push({ type, status, message, createdAt: now() });
    events.set(orderId, list);
  }

  function seedOrder(
    ownerId: string,
    body: S["CreateOrderRequest"],
    status: S["Order"]["status"] = "PENDING",
    currentDriverId: string | null = null,
    jobStatus: S["DocumentJob"]["status"] = "FAILED",
  ) {
    const order: S["Order"] = {
      ...body,
      id: randomUUID(),
      senderId: ownerId,
      trackingCode: randomBytes(16).toString("base64url"),
      currentDriverId,
      feeVnd: feeFor(body.weightGram),
      status,
      version: 1,
      createdAt: now(),
      updatedAt: now(),
    };
    orders.unshift(order);
    events.set(order.id, [
      {
        type: "STATUS",
        status,
        message: status === "DELIVERED" ? "Đã giao hàng" : "Đã tạo đơn",
        createdAt: now(),
      },
    ]);
    jobs.set(order.id, {
      id: randomUUID(),
      orderId: order.id,
      status: jobStatus,
      attempts: 1,
      lastErrorCode: jobStatus === "FAILED" ? "DEMO" : null,
      updatedAt: now(),
    });
    proofsByOrder.set(order.id, []);
    return order;
  }

  // Seed 1: Delivered order for sender@demo.test (preserves P1 mock expectations)
  const deliveredSeed = seedOrder(
    sender1.id,
    {
      pickupContactName: "Người gửi mẫu",
      pickupPhone: "0900000001",
      pickupAddress: "Điểm lấy mẫu",
      recipientName: "Người nhận mẫu",
      recipientPhone: "0900000002",
      deliveryAddress: "Điểm giao mẫu",
      weightGram: 500,
    },
    "DELIVERED",
    null,
    "READY",
  );
  const seedProof: S["Proof"] = {
    id: randomUUID(),
    orderId: deliveredSeed.id,
    mimeType: "image/png",
    sizeBytes: SAMPLE_PNG.length,
    createdAt: now(),
  };
  proofsByOrder.get(deliveredSeed.id)!.push(seedProof);
  proofFiles.set(seedProof.id, { mimeType: "image/png", bytes: SAMPLE_PNG });

  // Operational seeds owned by sender2 so sender1's initial list stays clean
  seedOrder(
    sender2.id,
    {
      pickupContactName: "Kho Quận 1",
      pickupPhone: "0901111222",
      pickupAddress: "10 Nguyễn Huệ, Quận 1",
      recipientName: "Trần Văn Bình",
      recipientPhone: "0903333444",
      deliveryAddress: "25 Lê Lợi, Quận 1",
      weightGram: 1200,
      note: "Giao giờ hành chính",
    },
    "PENDING",
    null,
    "READY",
  );

  seedOrder(
    sender2.id,
    {
      pickupContactName: "Kho Quận 3",
      pickupPhone: "0905555666",
      pickupAddress: "88 Võ Văn Tần, Quận 3",
      recipientName: "Lê Thị Mai",
      recipientPhone: "0907777888",
      deliveryAddress: "120 Điện Biên Phủ, Quận 3",
      weightGram: 2000,
    },
    "ASSIGNED",
    driver1.id,
    "READY",
  );

  seedOrder(
    sender2.id,
    {
      pickupContactName: "Kho Phú Nhuận",
      pickupPhone: "0908888999",
      pickupAddress: "15 Phan Đăng Lưu, Phú Nhuận",
      recipientName: "Phạm Quốc Bảo",
      recipientPhone: "0909999000",
      deliveryAddress: "42 Hoàng Văn Thụ, Tân Bình",
      weightGram: 800,
    },
    "DELIVERY_FAILED",
    driver1.id,
    "READY",
  );

  function refreshHandoverExpiries() {
    const nowMs = Date.now();
    for (const item of handovers) {
      if (
        item.record.status === "PENDING" &&
        Date.parse(item.record.expiresAt) <= nowMs
      ) {
        item.record.status = "EXPIRED";
      }
    }
  }

  function canReadOrder(user: S["User"], order: S["Order"]) {
    if (user.role === "DISPATCHER" || user.role === "ADMIN") return true;
    if (user.role === "SENDER") return order.senderId === user.id;
    if (user.role === "DRIVER") return order.currentDriverId === user.id;
    return false;
  }

  return {
    name: "quickship-ops-fixture",
    apply: "serve",
    configureServer(server) {
      server.middlewares.use("/api/v1", async (req, res, next) => {
        try {
          refreshHandoverExpiries();
          const url = new URL(req.url || "/", "http://localhost");
          const path = url.pathname;
          const method = req.method || "GET";

          const reply = (
            data: unknown,
            status = 200,
            meta?: S["PageMeta"],
          ) => {
            res.writeHead(status, {
              "content-type": "application/json",
              "x-request-id": randomUUID(),
            });
            res.end(JSON.stringify(meta ? { data, meta } : { data }));
          };

          const fail = (
            status: number,
            message: string,
            code = status === 409
              ? "STATE_CONFLICT"
              : status === 401
                ? "UNAUTHENTICATED"
                : status === 403
                  ? "FORBIDDEN"
                  : status === 404
                    ? "NOT_FOUND"
                    : status === 413
                      ? "FILE_TOO_LARGE"
                      : status === 415
                        ? "UNSUPPORTED_MEDIA"
                        : "VALIDATION_ERROR",
          ) => {
            res.writeHead(status, {
              "content-type": "application/json",
              "x-request-id": randomUUID(),
            });
            res.end(
              JSON.stringify({
                error: {
                  code,
                  message,
                  requestId: randomUUID(),
                },
              }),
            );
          };

          const paginate = (rows: unknown[]) => {
            const page = Math.max(1, Number(url.searchParams.get("page") || 1));
            const pageSize = Math.min(
              100,
              Math.max(1, Number(url.searchParams.get("pageSize") || 20)),
            );
            return reply(
              rows.slice((page - 1) * pageSize, page * pageSize),
              200,
              { page, pageSize, total: rows.length },
            );
          };

          const contentType = String(req.headers["content-type"] || "");
          const chunks: Buffer[] = [];
          for await (const chunk of req) {
            chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
          }
          const rawBuffer = Buffer.concat(chunks);
          const isMultipart = contentType.includes("multipart/form-data");
          const rawText = isMultipart ? "" : rawBuffer.toString("utf8");
          const body =
            !isMultipart && rawText ? JSON.parse(rawText) : ({} as Record<string, unknown>);

          // Public endpoints
          if (path === "/auth/login" && method === "POST") {
            const email = String(body.email || "").trim().toLowerCase();
            const password = String(body.password || "");
            const user = usersByEmail.get(email);
            if (!user || password !== "quickship-demo") {
              return fail(401, "Sai email hoặc mật khẩu thử nghiệm.");
            }
            if (!user.isActive) {
              return fail(403, "Tài khoản đã bị vô hiệu hóa.", "ACCOUNT_DISABLED");
            }
            if (user.role === "DRIVER") {
              readyDriverIds.delete(user.id);
            }
            const accessToken = randomUUID();
            tokens.set(accessToken, user);
            return reply({ user, accessToken, expiresIn: 3600 });
          }

          if (path.startsWith("/tracking/") && method === "GET") {
            const code = decodeURIComponent(path.slice(10));
            const order = orders.find((o) => o.trackingCode === code);
            return order
              ? reply({
                  trackingCode: order.trackingCode,
                  status: order.status,
                  events: events.get(order.id) || [],
                })
              : fail(404, "Không tìm thấy vận đơn.");
          }

          if (path === "/sample-slip.pdf" && method === "GET") {
            res.setHeader("Content-Type", "application/pdf");
            res.setHeader(
              "Content-Disposition",
              'attachment; filename="mock-slip.pdf"',
            );
            return res.end(buildMockPdf());
          }

          if (path.startsWith("/sample-proof/") && method === "GET") {
            const pid = path.slice("/sample-proof/".length);
            const file = proofFiles.get(pid);
            if (!file) return fail(404, "Không tìm thấy ảnh.");
            res.setHeader("content-type", file.mimeType);
            return res.end(file.bytes);
          }

          // Authenticated endpoints
          const authHeader = String(req.headers.authorization || "");
          const token = authHeader.startsWith("Bearer ")
            ? authHeader.slice(7)
            : "";
          const user = tokens.get(token);
          if (!user) return fail(401, "Vui lòng đăng nhập.");
          if (!user.isActive) {
            return fail(403, "Tài khoản đã bị khóa.", "ACCOUNT_DISABLED");
          }

          if (path === "/auth/me" && method === "GET") {
            return reply(user);
          }

          const withIdempotency = (
            handler: () => { status?: number; data: unknown } | null,
          ) => {
            const key = String(req.headers["idempotency-key"] || "");
            if (!key) return fail(400, "Thiếu header Idempotency-Key.");
            const scope = `${user.id}:${method}:${path}:${key}`;
            const hit = idempotency.get(scope);
            if (hit) {
              if (hit.rawBody !== rawText) {
                return fail(
                  409,
                  "Khóa Idempotency-Key đã dùng cho dữ liệu khác.",
                  "IDEMPOTENCY_CONFLICT",
                );
              }
              return reply(hit.payload, hit.status);
            }
            const out = handler();
            if (!out) return;
            const status = out.status ?? 200;
            idempotency.set(scope, {
              rawBody: rawText,
              status,
              payload: structuredClone(out.data),
            });
            return reply(out.data, status);
          };

          const downloadLink = (subpath: string) => ({
            url: new URL(
              "/api/v1/" + subpath,
              "http://" + (req.headers.host || "127.0.0.1:5173"),
            ).href,
            expiresAt: new Date(Date.now() + 300_000).toISOString(),
          });

          // Driver online availability toggle (mock mode)
          if (path === "/drivers/me/availability" && method === "POST") {
            if (user.role !== "DRIVER") {
              return fail(403, "Chỉ tài xế mới cập nhật trạng thái nhận đơn.");
            }
            const ready = Boolean(body.ready);
            if (ready) readyDriverIds.add(user.id);
            else readyDriverIds.delete(user.id);
            return reply({ ready });
          }

          // Drivers list (only active AND online-ready drivers)
          if (path === "/drivers" && method === "GET") {
            if (user.role !== "DISPATCHER" && user.role !== "ADMIN") {
              return fail(403, "Không có quyền xem danh sách tài xế.");
            }
            const readyDrivers = [...usersByEmail.values()].filter(
              (u) =>
                u.role === "DRIVER" &&
                u.isActive &&
                readyDriverIds.has(u.id),
            );
            return paginate(readyDrivers);
          }

          // Quote & Create order
          if (path === "/orders/quote" && method === "POST") {
            if (user.role !== "SENDER") return fail(403, "Không có quyền.");
            const weightGram = Number(body.weightGram);
            if (!Number.isInteger(weightGram) || weightGram < 1 || weightGram > 30000) {
              return fail(400, "Khối lượng không hợp lệ.");
            }
            return reply({ feeVnd: feeFor(weightGram), currency: "VND" });
          }

          if (path === "/orders" && method === "POST") {
            if (user.role !== "SENDER") return fail(403, "Không có quyền.");
            return withIdempotency(() => {
              const created = seedOrder(
                user.id,
                body as unknown as S["CreateOrderRequest"],
                "PENDING",
                null,
                "FAILED",
              );
              return { status: 201, data: created };
            });
          }

          if (path === "/orders" && method === "GET") {
            const statusFilter = url.searchParams.get("status");
            const visible = orders.filter(
              (o) =>
                canReadOrder(user, o) &&
                (!statusFilter || o.status === statusFilter),
            );
            return paginate(visible);
          }

          // Proof preview & download
          if (path.startsWith("/proofs/") && method === "GET") {
            const [, , proofId, sub] = path.split("/");
            let ownerOrder: S["Order"] | undefined;
            for (const [oid, list] of proofsByOrder.entries()) {
              if (list.some((p) => p.id === proofId)) {
                ownerOrder = orders.find((o) => o.id === oid);
                break;
              }
            }
            const file = proofFiles.get(proofId);
            if (!ownerOrder || !file || !canReadOrder(user, ownerOrder)) {
              return fail(404, "Không tìm thấy bằng chứng giao hàng.");
            }
            if (sub === "content") {
              res.setHeader("content-type", file.mimeType);
              res.setHeader("cache-control", "private, no-store");
              return res.end(file.bytes);
            }
            if (sub === "download") {
              return reply(downloadLink("sample-proof/" + proofId));
            }
          }

          // Incidents list
          if (path === "/incidents" && method === "GET") {
            if (user.role !== "DISPATCHER" && user.role !== "ADMIN") {
              return fail(403, "Không có quyền xem sự cố.");
            }
            return paginate(incidents);
          }

          // Handovers endpoints
          if (path === "/handovers" && method === "GET") {
            if (user.role === "SENDER") return fail(403, "Không có quyền.");
            const visible =
              user.role === "DRIVER"
                ? handovers
                    .map((h) => h.record)
                    .filter(
                      (h) =>
                        h.status === "PENDING" &&
                        (h.fromDriverId === user.id || h.toDriverId === user.id),
                    )
                : handovers.map((h) => h.record);
            return paginate(visible);
          }

          if (path === "/handovers" && method === "POST") {
            if (user.role !== "DISPATCHER" && user.role !== "ADMIN") {
              return fail(403, "Không có quyền tạo bàn giao.");
            }
            return withIdempotency(() => {
              const incidentId = String(body.incidentId || "");
              const toDriverId = String(body.toDriverId || "");
              const incident = incidents.find((i) => i.id === incidentId);
              if (!incident) {
                fail(404, "Không tìm thấy sự cố.");
                return null;
              }
              if (incident.status !== "OPEN") {
                fail(409, "Sự cố đã được đóng.");
                return null;
              }
              const order = orders.find((o) => o.id === incident.orderId);
              if (
                !order ||
                !order.currentDriverId ||
                !["PICKED_UP", "IN_TRANSIT"].includes(order.status)
              ) {
                fail(409, "Trạng thái đơn không hợp lệ để bàn giao.");
                return null;
              }
              const targetDriver = [...usersByEmail.values()].find(
                (u) => u.id === toDriverId && u.role === "DRIVER" && u.isActive,
              );
              if (!targetDriver || targetDriver.id === order.currentDriverId) {
                fail(400, "Tài xế nhận bàn giao không hợp lệ.");
                return null;
              }
              if (!readyDriverIds.has(targetDriver.id)) {
                fail(
                  409,
                  "Tài xế nhận chưa bật trạng thái Sẵn sàng nhận đơn.",
                );
                return null;
              }
              const existingPending = handovers.find(
                (h) =>
                  h.record.orderId === order.id &&
                  h.record.status === "PENDING",
              );
              if (existingPending) {
                fail(409, "Đơn hàng đang có yêu cầu bàn giao chờ xác nhận.");
                return null;
              }
              const ttlHeader = Number(req.headers["x-mock-ttl-ms"] || 0);
              const ttlMs = ttlHeader > 0 ? ttlHeader : 15 * 60 * 1000;
              const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
              const record: S["Handover"] = {
                id: randomUUID(),
                orderId: order.id,
                incidentId: incident.id,
                fromDriverId: order.currentDriverId,
                toDriverId: targetDriver.id,
                status: "PENDING",
                expiresAt: new Date(Date.now() + ttlMs).toISOString(),
                createdAt: now(),
              };
              handovers.unshift({ record, code, attempts: 0 });
              addEvent(
                order.id,
                "HANDOVER_REQUESTED",
                order.status,
                "Điều phối đã khởi tạo yêu cầu bàn giao tài xế",
              );
              const created: S["CreatedHandover"] = {
                handover: record,
                confirmationCode: code,
              };
              return { status: 201, data: created };
            });
          }

          if (path.startsWith("/handovers/") && method === "POST") {
            const [, , handoverId, sub] = path.split("/");
            const entry = handovers.find((h) => h.record.id === handoverId);
            if (!entry) return fail(404, "Không tìm thấy yêu cầu bàn giao.");

            if (sub === "cancel") {
              if (user.role !== "DISPATCHER" && user.role !== "ADMIN") {
                return fail(403, "Không có quyền hủy bàn giao.");
              }
              return withIdempotency(() => {
                const reason = String(body.reason || "").trim();
                if (!reason) {
                  fail(400, "Vui lòng nhập lý do hủy bàn giao.");
                  return null;
                }
                if (entry.record.status !== "PENDING") {
                  fail(409, "Yêu cầu bàn giao không còn ở trạng thái chờ.");
                  return null;
                }
                entry.record.status = "CANCELLED";
                return { data: entry.record };
              });
            }

            if (sub === "confirm") {
              if (user.role !== "DRIVER") {
                return fail(403, "Chỉ tài xế nhận mới được xác nhận bàn giao.");
              }
              if (entry.record.toDriverId !== user.id) {
                return fail(404, "Không tìm thấy yêu cầu bàn giao.");
              }
              return withIdempotency(() => {
                if (entry.record.status === "EXPIRED") {
                  fail(409, "Mã bàn giao đã hết hạn (quá 15 phút).");
                  return null;
                }
                if (entry.record.status === "LOCKED") {
                  fail(
                    409,
                    "Yêu cầu bàn giao đã bị khóa do nhập sai quá 5 lần.",
                  );
                  return null;
                }
                if (entry.record.status !== "PENDING") {
                  fail(409, "Yêu cầu bàn giao không còn hiệu lực.");
                  return null;
                }
                const order = orders.find(
                  (o) => o.id === entry.record.orderId,
                );
                if (
                  !order ||
                  order.currentDriverId !== entry.record.fromDriverId ||
                  !["PICKED_UP", "IN_TRANSIT"].includes(order.status)
                ) {
                  fail(409, "Trạng thái vận đơn đã thay đổi.");
                  return null;
                }
                const submitted = String(body.code || "").trim();
                if (submitted !== entry.code) {
                  entry.attempts += 1;
                  if (entry.attempts >= 5) {
                    entry.record.status = "LOCKED";
                    fail(
                      409,
                      "Đã nhập sai 5 lần. Yêu cầu bàn giao đã bị khóa.",
                    );
                    return null;
                  }
                  fail(
                    400,
                    `Mã xác nhận không đúng (còn ${5 - entry.attempts} lần thử).`,
                  );
                  return null;
                }
                entry.record.status = "CONFIRMED";
                order.currentDriverId = user.id;
                order.version += 1;
                order.updatedAt = now();
                const inc = incidents.find(
                  (i) => i.id === entry.record.incidentId,
                );
                if (inc) inc.status = "RESOLVED";
                addEvent(
                  order.id,
                  "HANDOVER_COMPLETED",
                  order.status,
                  "Đã hoàn tất bàn giao vận đơn cho tài xế mới",
                );
                return { data: entry.record };
              });
            }
          }

          // Order-scoped routes: /orders/:orderId/...
          const [, prefix, orderId, ...tail] = path.split("/");
          const order = orders.find((o) => o.id === orderId);
          if (prefix !== "orders" || !order) {
            return fail(404, "Không tìm thấy vận đơn.");
          }
          if (!canReadOrder(user, order)) {
            return fail(404, "Không tìm thấy vận đơn.");
          }

          const action = tail.join("/");
          const job = jobs.get(order.id)!;

          if (!action && method === "GET") return reply(order);

          if (action === "timeline" && method === "GET") {
            return reply({
              orderId: order.id,
              events: events.get(order.id) || [],
            });
          }

          if (action === "proofs" && method === "GET") {
            return paginate(proofsByOrder.get(order.id) || []);
          }

          if (action === "proofs" && method === "POST") {
            if (user.role !== "DRIVER") return fail(403, "Không có quyền.");
            if (
              order.currentDriverId !== user.id ||
              order.status !== "IN_TRANSIT"
            ) {
              return fail(
                409,
                "Chỉ được tải ảnh khi đơn đang ở trạng thái Đang giao.",
              );
            }
            if (!isMultipart) {
              return fail(415, "Yêu cầu định dạng multipart/form-data.");
            }
            const form = await new Response(rawBuffer, {
              headers: { "content-type": contentType },
            }).formData();
            const uploaded = form.get("file");
            if (!(uploaded instanceof File)) {
              return fail(400, "Thiếu file ảnh bằng chứng.");
            }
            if (uploaded.size < 1 || uploaded.size > 5 * 1024 * 1024) {
              return fail(413, "Kích thước ảnh vượt quá 5 MiB.");
            }
            if (
              !["image/jpeg", "image/png", "image/webp"].includes(uploaded.type)
            ) {
              return fail(415, "Định dạng ảnh không được hỗ trợ.");
            }
            const fileBytes = Buffer.from(await uploaded.arrayBuffer());
            if (!hasValidImageMagic(fileBytes, uploaded.type)) {
              return fail(415, "Nội dung file ảnh không hợp lệ.");
            }
            const proof: S["Proof"] = {
              id: randomUUID(),
              orderId: order.id,
              mimeType: uploaded.type,
              sizeBytes: fileBytes.length,
              createdAt: now(),
            };
            proofFiles.set(proof.id, {
              mimeType: uploaded.type,
              bytes: fileBytes,
            });
            proofsByOrder.get(order.id)!.unshift(proof);
            return reply(proof, 201);
          }

          if (action === "document" && method === "GET") return reply(job);

          if (action === "document/retry" && method === "POST") {
            if (user.role === "DRIVER") return fail(403, "Không có quyền.");
            return withIdempotency(() => {
              if (job.status !== "FAILED") {
                fail(409, "Chỉ tạo lại khi phiếu ở trạng thái lỗi.");
                return null;
              }
              job.status = "PENDING";
              job.lastErrorCode = null;
              job.updatedAt = now();
              setTimeout(() => {
                job.status = "READY";
                job.updatedAt = now();
              }, 500);
              return { status: 202, data: job };
            });
          }

          if (action === "document/download" && method === "GET") {
            return job.status === "READY"
              ? reply(downloadLink("sample-slip.pdf"))
              : fail(409, "Phiếu chưa sẵn sàng.");
          }

          if (action === "assign" && method === "POST") {
            if (user.role !== "DISPATCHER" && user.role !== "ADMIN") {
              return fail(403, "Không có quyền phân công.");
            }
            return withIdempotency(() => {
              if (order.status !== "PENDING") {
                fail(409, "Chỉ phân công được đơn ở trạng thái Chờ phân công.");
                return null;
              }
              const driverId = String(body.driverId || "");
              const drv = [...usersByEmail.values()].find(
                (u) => u.id === driverId && u.role === "DRIVER" && u.isActive,
              );
              if (!drv) {
                fail(400, "Tài xế không hợp lệ.");
                return null;
              }
              if (!readyDriverIds.has(drv.id)) {
                fail(409, "Tài xế này hiện chưa bật Sẵn sàng nhận đơn.");
                return null;
              }
              order.status = "ASSIGNED";
              order.currentDriverId = drv.id;
              order.version += 1;
              order.updatedAt = now();
              addEvent(order.id, "ASSIGNED", "ASSIGNED", "Đã phân công tài xế");
              return { data: order };
            });
          }

          if (action === "reassign" && method === "POST") {
            if (user.role !== "DISPATCHER" && user.role !== "ADMIN") {
              return fail(403, "Không có quyền đổi tài xế.");
            }
            return withIdempotency(() => {
              if (order.status !== "ASSIGNED") {
                fail(409, "Chỉ đổi tài xế trước khi lấy hàng.");
                return null;
              }
              const driverId = String(body.driverId || "");
              const drv = [...usersByEmail.values()].find(
                (u) => u.id === driverId && u.role === "DRIVER" && u.isActive,
              );
              if (!drv || drv.id === order.currentDriverId) {
                fail(400, "Tài xế thay thế không hợp lệ.");
                return null;
              }
              if (!readyDriverIds.has(drv.id)) {
                fail(
                  409,
                  "Tài xế thay thế hiện chưa bật Sẵn sàng nhận đơn.",
                );
                return null;
              }
              order.currentDriverId = drv.id;
              order.version += 1;
              order.updatedAt = now();
              addEvent(
                order.id,
                "REASSIGNED",
                "ASSIGNED",
                "Điều phối đã đổi tài xế phụ trách",
              );
              return { data: order };
            });
          }

          if (action === "cancel" && method === "POST") {
            if (user.role === "DRIVER") {
              return fail(403, "Tài xế không có quyền hủy đơn.");
            }
            return withIdempotency(() => {
              const reason = String(body.reason || "").trim();
              if (!reason) {
                fail(400, "Vui lòng nhập lý do hủy.");
                return null;
              }
              if (!["PENDING", "ASSIGNED"].includes(order.status)) {
                fail(409, "Không thể hủy đơn sau khi đã lấy hàng.");
                return null;
              }
              order.status = "CANCELLED";
              order.currentDriverId = null;
              order.version += 1;
              order.updatedAt = now();
              addEvent(order.id, "CANCELLED", "CANCELLED", "Đã hủy đơn");
              return { data: order };
            });
          }

          if (action === "pickup" && method === "POST") {
            if (user.role !== "DRIVER") return fail(403, "Không có quyền.");
            return withIdempotency(() => {
              if (
                order.status !== "ASSIGNED" ||
                order.currentDriverId !== user.id
              ) {
                fail(409, "Không thể lấy hàng ở trạng thái hiện tại.");
                return null;
              }
              order.status = "PICKED_UP";
              order.version += 1;
              order.updatedAt = now();
              addEvent(
                order.id,
                "PICKED_UP",
                "PICKED_UP",
                "Tài xế đã lấy hàng",
              );
              return { data: order };
            });
          }

          if (action === "start-delivery" && method === "POST") {
            if (user.role !== "DRIVER") return fail(403, "Không có quyền.");
            return withIdempotency(() => {
              if (
                order.status !== "PICKED_UP" ||
                order.currentDriverId !== user.id
              ) {
                fail(409, "Đơn chưa ở trạng thái Đã lấy hàng.");
                return null;
              }
              order.status = "IN_TRANSIT";
              order.version += 1;
              order.updatedAt = now();
              addEvent(
                order.id,
                "IN_TRANSIT",
                "IN_TRANSIT",
                "Tài xế đang giao hàng",
              );
              return { data: order };
            });
          }

          if (action === "deliver" && method === "POST") {
            if (user.role !== "DRIVER") return fail(403, "Không có quyền.");
            return withIdempotency(() => {
              if (
                order.status !== "IN_TRANSIT" ||
                order.currentDriverId !== user.id
              ) {
                fail(409, "Đơn không ở trạng thái Đang giao.");
                return null;
              }
              const proofId = String(body.proofId || "");
              const validProof = (proofsByOrder.get(order.id) || []).some(
                (p) => p.id === proofId,
              );
              if (!validProof) {
                fail(400, "Bằng chứng giao hàng không thuộc vận đơn này.");
                return null;
              }
              order.status = "DELIVERED";
              order.currentDriverId = null;
              order.version += 1;
              order.updatedAt = now();
              for (const h of handovers) {
                if (
                  h.record.orderId === order.id &&
                  h.record.status === "PENDING"
                ) {
                  h.record.status = "CANCELLED";
                }
              }
              for (const inc of incidents) {
                if (inc.orderId === order.id && inc.status === "OPEN") {
                  inc.status = "RESOLVED";
                }
              }
              addEvent(order.id, "DELIVERED", "DELIVERED", "Đã giao thành công");
              return { data: order };
            });
          }

          if (action === "fail-delivery" && method === "POST") {
            if (user.role !== "DRIVER") return fail(403, "Không có quyền.");
            return withIdempotency(() => {
              const reason = String(body.reason || "").trim();
              if (!reason) {
                fail(400, "Vui lòng nhập lý do giao thất bại.");
                return null;
              }
              if (
                order.status !== "IN_TRANSIT" ||
                order.currentDriverId !== user.id
              ) {
                fail(409, "Đơn không ở trạng thái Đang giao.");
                return null;
              }
              order.status = "DELIVERY_FAILED";
              order.version += 1;
              order.updatedAt = now();
              addEvent(
                order.id,
                "DELIVERY_FAILED",
                "DELIVERY_FAILED",
                "Giao hàng chưa thành công",
              );
              return { data: order };
            });
          }

          if (action === "retry-delivery" && method === "POST") {
            if (user.role !== "DISPATCHER" && user.role !== "ADMIN") {
              return fail(403, "Không có quyền cho giao lại.");
            }
            return withIdempotency(() => {
              const reason = String(body.reason || "").trim();
              if (!reason) {
                fail(400, "Vui lòng nhập lý do cho giao lại.");
                return null;
              }
              if (order.status !== "DELIVERY_FAILED") {
                fail(409, "Đơn không ở trạng thái Giao thất bại.");
                return null;
              }
              order.status = "IN_TRANSIT";
              order.version += 1;
              order.updatedAt = now();
              addEvent(
                order.id,
                "RETRY_DELIVERY",
                "IN_TRANSIT",
                "Điều phối yêu cầu giao lại đơn hàng",
              );
              return { data: order };
            });
          }

          if (action === "return" && method === "POST") {
            if (user.role !== "DISPATCHER" && user.role !== "ADMIN") {
              return fail(403, "Không có quyền xác nhận hoàn hàng.");
            }
            return withIdempotency(() => {
              const reason = String(body.reason || "").trim();
              if (!reason) {
                fail(400, "Vui lòng nhập lý do hoàn hàng.");
                return null;
              }
              if (order.status !== "DELIVERY_FAILED") {
                fail(409, "Đơn không ở trạng thái Giao thất bại.");
                return null;
              }
              order.status = "RETURNED";
              order.currentDriverId = null;
              order.version += 1;
              order.updatedAt = now();
              for (const h of handovers) {
                if (
                  h.record.orderId === order.id &&
                  h.record.status === "PENDING"
                ) {
                  h.record.status = "CANCELLED";
                }
              }
              for (const inc of incidents) {
                if (inc.orderId === order.id && inc.status === "OPEN") {
                  inc.status = "RESOLVED";
                }
              }
              addEvent(
                order.id,
                "RETURNED",
                "RETURNED",
                "Đã hoàn trả kiện hàng về người gửi",
              );
              return { data: order };
            });
          }

          if (action === "incidents" && method === "POST") {
            if (user.role !== "DRIVER") return fail(403, "Không có quyền.");
            return withIdempotency(() => {
              const reason = String(body.reason || "").trim();
              if (!reason) {
                fail(400, "Vui lòng mô tả sự cố.");
                return null;
              }
              if (
                order.currentDriverId !== user.id ||
                !["PICKED_UP", "IN_TRANSIT"].includes(order.status)
              ) {
                fail(
                  409,
                  "Chỉ báo sự cố cho đơn đang giữ sau khi lấy hàng.",
                );
                return null;
              }
              const alreadyOpen = incidents.some(
                (i) => i.orderId === order.id && i.status === "OPEN",
              );
              if (alreadyOpen) {
                fail(409, "Vận đơn này đã có sự cố đang mở.");
                return null;
              }
              const created: S["Incident"] = {
                id: randomUUID(),
                orderId: order.id,
                reportedBy: user.id,
                reason,
                status: "OPEN",
                createdAt: now(),
              };
              incidents.unshift(created);
              addEvent(
                order.id,
                "INCIDENT_REPORTED",
                order.status,
                "Tài xế báo cáo sự cố trên đường",
              );
              return { status: 201, data: created };
            });
          }

          return fail(409, "Thao tác không hợp lệ.");
        } catch (error) {
          next(error);
        }
      });
    },
  };
}
