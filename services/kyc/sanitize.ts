export function sanitizeKycFile(mimeType: string, input: Uint8Array) {
  const bytes = Buffer.from(input);
  if (mimeType === "application/pdf") {
    if (!bytes.subarray(0, 5).equals(Buffer.from("%PDF-"))) {
      throw new Error("The document is not a valid PDF.");
    }
    return bytes;
  }

  if (mimeType === "image/jpeg") {
    if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) {
      throw new Error("The document is not a valid JPEG image.");
    }
    const segments: Buffer[] = [bytes.subarray(0, 2)];
    let offset = 2;
    while (offset + 4 <= bytes.length && bytes[offset] === 0xff) {
      const marker = bytes[offset + 1];
      if (marker === 0xda) {
        segments.push(bytes.subarray(offset));
        return Buffer.concat(segments);
      }
      if (marker === 0xd9 || marker === 0xd8) {
        segments.push(bytes.subarray(offset, offset + 2));
        offset += 2;
        continue;
      }
      const segmentLength = bytes.readUInt16BE(offset + 2);
      if (segmentLength < 2 || offset + segmentLength + 2 > bytes.length) {
        throw new Error("The JPEG image has invalid metadata.");
      }
      const end = offset + segmentLength + 2;
      if (marker !== 0xe1) segments.push(bytes.subarray(offset, end));
      offset = end;
    }
    throw new Error("The JPEG image is incomplete.");
  }

  if (mimeType === "image/png") {
    const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
    if (bytes.length < 20 || !bytes.subarray(0, 8).equals(signature)) {
      throw new Error("The document is not a valid PNG image.");
    }
    const chunks: Buffer[] = [bytes.subarray(0, 8)];
    let offset = 8;
    let foundEnd = false;
    while (offset + 12 <= bytes.length) {
      const length = bytes.readUInt32BE(offset);
      const end = offset + 12 + length;
      if (end > bytes.length) throw new Error("The PNG image has invalid metadata.");
      const chunkType = bytes.toString("ascii", offset + 4, offset + 8);
      if (chunkType !== "eXIf") chunks.push(bytes.subarray(offset, end));
      offset = end;
      if (chunkType === "IEND") {
        foundEnd = true;
        break;
      }
    }
    if (!foundEnd) throw new Error("The PNG image is incomplete.");
    return Buffer.concat(chunks);
  }

  throw new Error("Only PDF, JPEG, and PNG documents are accepted.");
}
