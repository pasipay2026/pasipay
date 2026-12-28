export function convertSvgQrToPngDataUrl(svgDataUrl: string, size = 768): Promise<string> {
  if (!svgDataUrl.startsWith("data:image/svg+xml")) {
    return Promise.reject(new Error("The QR image is not an SVG data URL."));
  }

  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => {
      const canvas = document.createElement("canvas");
      canvas.width = size;
      canvas.height = size;
      const context = canvas.getContext("2d");
      if (!context) {
        reject(new Error("PNG image conversion is not supported in this browser."));
        return;
      }

      try {
        context.fillStyle = "#FFFFFF";
        context.fillRect(0, 0, size, size);
        context.drawImage(image, 0, 0, size, size);
        resolve(canvas.toDataURL("image/png"));
      } catch (error) {
        reject(error instanceof Error ? error : new Error("The QR image could not be converted to PNG."));
      }
    };
    image.onerror = () => reject(new Error("The QR image could not be loaded for PNG conversion."));
    image.src = svgDataUrl;
  });
}
