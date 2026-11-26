
import QRCode from "qrcode";

export function buildTrackingUrl(
  publicAppUrl: string,
  trackingCode: string
): string {
  if (!/^[A-Za-z0-9_-]{22}$/.test(trackingCode)) {
    throw new Error("Invalid tracking code");
  }

  const url = new URL(publicAppUrl);

  if (
    url.protocol !== "http:" &&
    url.protocol !== "https:"
  ) {
    throw new Error("Invalid public application protocol");
  }

  if (url.username || url.password) {
    throw new Error("Invalid public application URL");
  }

  return new URL(
    `/track/${trackingCode}`,
    url.origin
  ).toString();
}

export async function generateTrackingQr(
  trackingUrl: string
): Promise<Buffer> {
  return QRCode.toBuffer(trackingUrl, {
    type: "png",
    errorCorrectionLevel: "M",
    width: 320,
    margin: 4,
    color: {
      dark: "#000000",
      light: "#FFFFFF"
    }
  });
}
