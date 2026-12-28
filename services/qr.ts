import QRCode from "qrcode";

const PASIPAY_CENTER_MARK = `
  <rect x="2" y="2" width="44" height="44" rx="12" fill="#171717"/>
  <path d="M16 32V16H27C31.4183 16 35 19.5817 35 24C35 28.4183 31.4183 32 27 32H16Z" stroke="#FFFFFF" stroke-width="4" stroke-linejoin="round"/>
  <circle cx="27" cy="24" r="2.5" fill="#FFFFFF"/>
  <text x="58" y="33" fill="#171717" font-family="Inter, Arial, sans-serif" font-size="26" font-weight="800" letter-spacing="-1">PasiPay</text>
`;

export async function createBrandedQrDataUrl(value: string): Promise<string> {
  const svg = await QRCode.toString(value, {
    type: "svg",
    width: 384,
    margin: 4,
    errorCorrectionLevel: "H",
    color: { dark: "#171717", light: "#FFFFFF" },
  });
  const viewBox = svg.match(/viewBox="0 0 ([\d.]+) ([\d.]+)"/);
  if (!viewBox) throw new Error("The QR code could not be generated.");

  const width = Number(viewBox[1]);
  const height = Number(viewBox[2]);
  const size = Math.min(width, height);
  if (!Number.isFinite(size) || size <= 0) {
    throw new Error("The QR code has invalid dimensions.");
  }

  const logoWidth = size * 0.38;
  const logoHeight = logoWidth * 48 / 184;
  const backingWidth = logoWidth + size * 0.04;
  const backingHeight = logoHeight + size * 0.06;
  const backingX = (size - backingWidth) / 2;
  const backingY = (size - backingHeight) / 2;
  const logoX = (size - logoWidth) / 2;
  const logoY = (size - logoHeight) / 2;
  const brandedCenter = `
    <rect x="${backingX}" y="${backingY}" width="${backingWidth}" height="${backingHeight}" rx="${size * 0.025}" fill="#FFFFFF"/>
    <svg x="${logoX}" y="${logoY}" width="${logoWidth}" height="${logoHeight}" viewBox="0 0 184 48">
      ${PASIPAY_CENTER_MARK}
    </svg>
  `;
  const closingTag = svg.lastIndexOf("</svg>");
  if (closingTag < 0) throw new Error("The QR code could not be generated.");

  const brandedSvg = `${svg.slice(0, closingTag)}${brandedCenter}${svg.slice(closingTag)}`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(brandedSvg)}`;
}
