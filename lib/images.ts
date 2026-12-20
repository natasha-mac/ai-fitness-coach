/**
 * Client-side image downscaling (PRD §7 cost control: ≤ 768 px before upload).
 */

export function fitWithin(
  width: number,
  height: number,
  maxDim: number
): { width: number; height: number } {
  if (width <= maxDim && height <= maxDim) {
    return { width, height };
  }
  const scale = maxDim / Math.max(width, height);
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}

async function decodeImage(file: Blob): Promise<ImageBitmap | HTMLImageElement> {
  try {
    // imageOrientation honours EXIF so phone photos aren't sideways.
    return await createImageBitmap(file, { imageOrientation: "from-image" });
  } catch {
    const url = URL.createObjectURL(file);
    try {
      const img = new Image();
      img.src = url;
      await img.decode();
      return img;
    } finally {
      URL.revokeObjectURL(url);
    }
  }
}

export async function downscaleImage(
  file: Blob,
  maxDim: number,
  quality: number
): Promise<Blob> {
  const source = await decodeImage(file);
  const srcWidth =
    "naturalWidth" in source ? source.naturalWidth : source.width;
  const srcHeight =
    "naturalHeight" in source ? source.naturalHeight : source.height;

  const { width, height } = fitWithin(srcWidth, srcHeight, maxDim);

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    throw new Error("Canvas not supported");
  }
  ctx.drawImage(source, 0, 0, width, height);
  if ("close" in source) {
    source.close();
  }

  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (blob) =>
        blob ? resolve(blob) : reject(new Error("Could not encode image")),
      "image/jpeg",
      quality
    );
  });
}
