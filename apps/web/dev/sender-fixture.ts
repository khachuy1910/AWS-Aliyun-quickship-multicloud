// Local UI fixture for vite --mode mock; never mounted in a production build.
import type { Plugin } from "vite";
import { randomBytes, randomUUID } from "node:crypto";
import type { components } from "../../../packages/contracts/src/openapi.generated";
type S = components["schemas"];
export function senderFixture(): Plugin {
  const senderId = randomUUID(),
    proofId = randomUUID(),
    now = () => new Date().toISOString();
  const orders: S["Order"][] = [],
    events = new Map<string, S["PublicEvent"][]>(),
    jobs = new Map<string, S["DocumentJob"]>();
  const tokens = new Map<string, S["User"]>(),
    replies = new Map<string, { hash: string; order: S["Order"] }>();
  function create(
    body: S["CreateOrderRequest"],
    status: S["Order"]["status"] = "PENDING",
  ) {
    const order: S["Order"] = {
      ...body,
      id: randomUUID(),
      senderId,
      trackingCode: randomBytes(16).toString("base64url"),
      currentDriverId: null,
      feeVnd: 20000 + 5000 * (Math.ceil(body.weightGram / 1000) - 1),
      status,
      version: 1,
      createdAt: now(),
      updatedAt: now(),
    };
    orders.unshift(order);
    events.set(order.id, [
      {
        type: "STATUS",
        message: status === "DELIVERED" ? "Đã giao hàng" : "Đã tạo đơn",
        status,
        createdAt: now(),
      },
    ]);
    jobs.set(order.id, {
      id: randomUUID(),
      orderId: order.id,
      status: "FAILED",
      attempts: 1,
      lastErrorCode: "DEMO",
      updatedAt: now(),
    });
    return order;
  }
  const delivered = create(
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
  );
  jobs.get(delivered.id)!.status = "READY";
  return {
    name: "quickship-sender-fixture",
    apply: "serve",
    configureServer(server) {
      server.middlewares.use("/api/v1", async (req, res, next) => {
        try {
          const url = new URL(req.url || "/", "http://localhost"),
            path = url.pathname;
          const reply = (data: unknown, status = 200, meta?: S["PageMeta"]) => {
            res.writeHead(status, { "content-type": "application/json" });
            res.end(JSON.stringify({ data, meta }));
          };
          const fail = (status: number, message: string) => {
            res.writeHead(status, { "content-type": "application/json" });
            res.end(
              JSON.stringify({
                error: {
                  code: status === 409 ? "STATE_CONFLICT" : "FIXTURE_ERROR",
                  message,
                  requestId: randomUUID(),
                },
              }),
            );
          };
          const paginate = (rows: unknown[]) => {
            const page = Number(url.searchParams.get("page") || 1),
              pageSize = Number(url.searchParams.get("pageSize") || 20);
            return reply(
              rows.slice((page - 1) * pageSize, page * pageSize),
              200,
              { page, pageSize, total: rows.length },
            );
          };
          let raw = "";
          for await (const chunk of req) raw += chunk;
          const body = raw ? JSON.parse(raw) : {};
          if (path === "/auth/login" && req.method === "POST") {
            const names: Record<string, S["User"]["role"]> = {
              sender: "SENDER",
              driver: "DRIVER",
              dispatch: "DISPATCHER",
              admin: "ADMIN",
            };
            const role = Object.entries(names).find(
              ([name]) => body.email === name + "@demo.test",
            )?.[1];
            if (!role || body.password !== "quickship-demo")
              return fail(401, "Sai email hoặc mật khẩu thử nghiệm.");
            const user = {
                id: role === "SENDER" ? senderId : randomUUID(),
                role,
                email: body.email,
                displayName: "Tài khoản mẫu",
                isActive: true,
              },
              accessToken = randomUUID();
            tokens.set(accessToken, user);
            return reply({ user, accessToken, expiresIn: 28800 });
          }
          if (path.startsWith("/tracking/")) {
            const order = orders.find((o) => o.trackingCode === path.slice(10));
            return order
              ? reply({
                  trackingCode: order.trackingCode,
                  status: order.status,
                  events: events.get(order.id),
                })
              : fail(404, "Không tìm thấy vận đơn.");
          }
          // Downloads in mock mode use harmless local samples only.
          if (path === "/sample-slip.pdf") {
            res.setHeader("Content-Type", "application/pdf");
            res.setHeader(
              "Content-Disposition",
              'attachment; filename="mock-slip.pdf"',
            );
            const objects = [
              "<< /Type /Catalog /Pages 2 0 R >>",
              "<< /Type /Pages /Count 1 /Kids [3 0 R] >>",
              "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 250 100] /Resources << /Font << /F 4 0 R >> >> /Contents 5 0 R >>",
              "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
            ];
            const content = "BT /F 14 Tf 18 50 Td (QuickShip - MOCK PDF) Tj ET";
            objects.push(
              "<< /Length " +
                content.length +
                " >>\nstream\n" +
                content +
                "\nendstream",
            );
            let pdf = "%PDF-1.4\n";
            const offsets = [0];
            objects.forEach((o, i) => {
              offsets.push(pdf.length);
              pdf += i + 1 + " 0 obj\n" + o + "\nendobj\n";
            });
            const xref = pdf.length;
            pdf +=
              "xref\n0 6\n0000000000 65535 f \n" +
              offsets
                .slice(1)
                .map((o) => String(o).padStart(10, "0") + " 00000 n \n")
                .join("") +
              "trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n" +
              xref +
              "\n%%EOF\n";
            return res.end(pdf);
          }
          if (path === "/sample-proof.png") {
            res.setHeader("content-type", "image/png");
            return res.end(
              Buffer.from(
                "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9WlRMfQAAAAASUVORK5CYII=",
                "base64",
              ),
            );
          }
          const user = tokens.get((req.headers.authorization || "").slice(7));
          if (!user) return fail(401, "Vui lòng đăng nhập.");
          if (user.role !== "SENDER") return fail(403, "Không có quyền.");
          const link = (file: string) =>
            reply({
              url: new URL("/api/v1/" + file, "http://" + req.headers.host)
                .href,
              expiresAt: new Date(Date.now() + 300000).toISOString(),
            });
          if (path === "/orders/quote")
            return reply({
              feeVnd: 20000 + 5000 * (Math.ceil(body.weightGram / 1000) - 1),
              currency: "VND",
            });
          if (path === "/orders" && req.method === "POST") {
            const key = String(req.headers["idempotency-key"] || "");
            if (!key) return fail(400, "Thiếu khóa yêu cầu.");
            const prior = replies.get(key);
            if (prior)
              return prior.hash === raw
                ? reply(prior.order, 201)
                : fail(409, "Yêu cầu đã thay đổi.");
            const order = create(body);
            replies.set(key, { hash: raw, order: { ...order } });
            return reply(order, 201);
          }
          if (path === "/orders")
            return paginate(
              orders.filter(
                (o) =>
                  (!url.searchParams.get("status") || url.searchParams.get("status") === o.status) &&
                  [o.trackingCode, o.recipientName].some(value => value.toLowerCase().includes((url.searchParams.get("q") || "").toLowerCase())),
              ),
            );
          if (path === "/proofs/" + proofId + "/content") {
            res.setHeader("content-type", "image/png");
            return res.end(
              Buffer.from(
                "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9WlRMfQAAAAASUVORK5CYII=",
                "base64",
              ),
            );
          }
          if (path === "/proofs/" + proofId + "/download")
            return link("sample-proof.png");
          const [, prefix, id, ...tail] = path.split("/");
          const order = orders.find((o) => o.id === id);
          if (prefix !== "orders" || !order)
            return fail(404, "Không tìm thấy đơn.");
          const action = tail.join("/"),
            job = jobs.get(id)!;
          if (!action) return reply(order);
          if (action === "timeline")
            return reply({ orderId: id, events: events.get(id) });
          if (action === "proofs")
            return paginate(
              order.id === delivered.id
                ? [
                    {
                      id: proofId,
                      orderId: id,
                      mimeType: "image/png",
                      sizeBytes: 68,
                      createdAt: now(),
                    },
                  ]
                : [],
            );
          if (action === "document") return reply(job);
          if (action === "document/retry") {
            job.status = "PENDING";
            job.lastErrorCode = null;
            setTimeout(() => {
              job.status = "READY";
            }, 500);
            return reply(job, 202);
          }
          if (action === "document/download")
            return job.status === "READY"
              ? link("sample-slip.pdf")
              : fail(409, "Phiếu chưa sẵn sàng.");
          if (
            action === "cancel" &&
            ["PENDING", "ASSIGNED"].includes(order.status)
          ) {
            order.status = "CANCELLED";
            order.version++;
            order.updatedAt = now();
            events.get(id)!.push({
              type: "CANCELLED",
              status: order.status,
              message: "Đã hủy đơn",
              createdAt: now(),
            });
            return reply(order);
          }
          fail(409, "Thao tác không hợp lệ.");
        } catch (error) {
          next(error);
        }
      });
    },
  };
}
