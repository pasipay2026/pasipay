import { afterEach, describe, expect, it, vi } from "vitest";
import { createBrandedQrDataUrl } from "@/services/qr";
import { convertSvgQrToPngDataUrl } from "@/services/qr-png";

afterEach(() => vi.unstubAllGlobals());

describe("createBrandedQrDataUrl", () => {
  it("creates a QR SVG with the PasiPay mark embedded in its center", async () => {
    const dataUrl = await createBrandedQrDataUrl("https://pasipay.example/events/event-123");
    const svg = decodeURIComponent(dataUrl.slice(dataUrl.indexOf(",") + 1));

    expect(dataUrl).toMatch(/^data:image\/svg\+xml;charset=utf-8,/);
    expect(svg).toContain('<svg xmlns="http://www.w3.org/2000/svg"');
    expect(svg).toContain('path stroke="#171717"');
    expect(svg).toContain('stroke="#FFFFFF"');
    expect(svg).toContain('<text x="58" y="33" fill="#171717"');
    expect(svg).toContain(">PasiPay</text>");
    expect(svg).not.toContain("#E87524");
  });
});

describe("convertSvgQrToPngDataUrl", () => {
  it("rasterizes an SVG QR into a white-backed PNG data URL", async () => {
    const context = {
      fillStyle: "",
      fillRect: vi.fn(),
      drawImage: vi.fn(),
    };
    const canvas = {
      width: 0,
      height: 0,
      getContext: vi.fn(() => context),
      toDataURL: vi.fn(() => "data:image/png;base64,AA=="),
    };
    class MockImage {
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;

      set src(_value: string) {
        this.onload?.();
      }
    }
    vi.stubGlobal("Image", MockImage);
    vi.stubGlobal("document", { createElement: vi.fn(() => canvas) });

    const png = await convertSvgQrToPngDataUrl("data:image/svg+xml;charset=utf-8,%3Csvg%2F%3E");

    expect(png).toBe("data:image/png;base64,AA==");
    expect(canvas.width).toBe(768);
    expect(canvas.height).toBe(768);
    expect(context.fillStyle).toBe("#FFFFFF");
    expect(context.drawImage).toHaveBeenCalledWith(expect.any(MockImage), 0, 0, 768, 768);
  });

  it("rejects non-SVG input", async () => {
    await expect(convertSvgQrToPngDataUrl("data:image/png;base64,AA=="))
      .rejects.toThrow("The QR image is not an SVG data URL.");
  });
});
