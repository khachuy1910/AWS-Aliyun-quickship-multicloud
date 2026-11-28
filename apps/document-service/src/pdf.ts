
import PDFDocument from "pdfkit";
import { fileURLToPath } from "node:url";

import type {
  DocumentSnapshot
} from "./document.schema.js";

import {
  buildTrackingUrl,
  generateTrackingQr
} from "./qr.js";

const regularFont = fileURLToPath(
  new URL(
    "../assets/fonts/NotoSans-Regular.ttf",
    import.meta.url
  )
);

const boldFont = fileURLToPath(
  new URL(
    "../assets/fonts/NotoSans-Bold.ttf",
    import.meta.url
  )
);

const numberFormat = new Intl.NumberFormat("vi-VN");

const dateFormat = new Intl.DateTimeFormat("vi-VN", {
  timeZone: "Asia/Ho_Chi_Minh",
  dateStyle: "short",
  timeStyle: "short"
});

export async function renderDocumentPdf(
  snapshot: DocumentSnapshot,
  publicAppUrl: string
): Promise<Buffer> {
  const trackingUrl = buildTrackingUrl(
    publicAppUrl,
    snapshot.trackingCode
  );

  const qrImage = await generateTrackingQr(trackingUrl);

  return new Promise<Buffer>((resolve, reject) => {
    const doc = new PDFDocument({
      size: "A4",
      margin: 40,
      info: {
        Title: "QuickShip - Phiếu giao hàng",
        Author: "QuickShip",
        Subject: snapshot.trackingCode
      }
    });

    const chunks: Buffer[] = [];

    doc.on("data", (chunk: Buffer) => {
      chunks.push(chunk);
    });

    doc.on("end", () => {
      resolve(Buffer.concat(chunks));
    });

    doc.on("error", reject);

    try {
      doc.registerFont("Regular", regularFont);
      doc.registerFont("Bold", boldFont);

      doc
        .font("Bold")
        .fontSize(26)
        .fillColor("#174C91")
        .text("QuickShip");

      doc
        .font("Regular")
        .fontSize(10)
        .fillColor("#64748B")
        .text("Express Delivery Service");

      doc.moveDown();

      doc
        .font("Bold")
        .fontSize(20)
        .fillColor("#111827")
        .text("PHIẾU GIAO HÀNG", {
          align: "center"
        });

      doc.moveDown();

      function section(title: string): void {
        doc.moveDown(0.7);

        doc
          .font("Bold")
          .fontSize(13)
          .fillColor("#174C91")
          .text(title);

        doc.moveDown(0.4);
      }

      function field(
        label: string,
        value: string
      ): void {
        doc
          .font("Bold")
          .fontSize(10)
          .fillColor("#111827")
          .text(`${label}: `, {
            continued: true
          });

        doc
          .font("Regular")
          .fontSize(10)
          .text(value);

        doc.moveDown(0.3);
      }

      section("THÔNG TIN VẬN ĐƠN");

      field("Mã vận đơn", snapshot.trackingCode);
      field("Mã đơn hàng", snapshot.orderId);

      field(
        "Ngày tạo",
        dateFormat.format(
          new Date(snapshot.createdAt)
        )
      );

      section("NGƯỜI GỬI");

      field("Họ tên", snapshot.pickupContactName);
      field("Điện thoại", snapshot.pickupPhone);
      field("Địa chỉ", snapshot.pickupAddress);

      section("NGƯỜI NHẬN");

      field("Họ tên", snapshot.recipientName);
      field("Điện thoại", snapshot.recipientPhone);
      field("Địa chỉ", snapshot.deliveryAddress);

      section("THÔNG TIN KIỆN HÀNG");

      field(
        "Khối lượng",
        `${numberFormat.format(
          snapshot.weightGram
        )} gram`
      );

      field(
        "Phí vận chuyển",
        `${numberFormat.format(
          snapshot.feeVnd
        )} VNĐ`
      );

      if (snapshot.note) {
        field("Ghi chú", snapshot.note);
      }

      const pageBottom =
        doc.page.height - doc.page.margins.bottom;

      if (doc.y + 235 > pageBottom) {
        doc.addPage();
      }

      section("TRA CỨU VẬN ĐƠN");

      doc.image(qrImage, {
        fit: [130, 130],
        align: "center"
      });

      doc.moveDown();

      doc
        .font("Regular")
        .fontSize(10)
        .fillColor("#111827")
        .text(
          "Quét mã QR để theo dõi trạng thái giao hàng.",
          { align: "center" }
        );

      doc
        .fillColor("#174C91")
        .fontSize(9)
        .text(trackingUrl, {
          align: "center",
          link: trackingUrl
        });

      doc.end();
    } catch (error) {
      doc.destroy();
      reject(error);
    }
  });
}
