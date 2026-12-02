export interface CompressedImageResult {
  blob: Blob;
  dataUrl: string;
  mimeType: string;
}

const ALLOWED_INPUT_MIMES = new Set(["image/jpeg", "image/png", "image/webp"]);

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error("Failed to encode image."));
    reader.readAsDataURL(blob);
  });
}

function loadImageElement(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(objectUrl);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error("Could not decode image file."));
    };
    img.src = objectUrl;
  });
}

function canvasToBlob(
  canvas: HTMLCanvasElement,
  mimeType: string,
  quality: number
): Promise<Blob | null> {
  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob), mimeType, quality);
  });
}

/**
 * Resizes an image <= 1200px, re-encodes via Canvas (stripping EXIF GPS/camera metadata),
 * and iterates quality down until size <= 300 KB.
 */
export async function compressImage(
  file: File,
  opts?: { maxDimension?: number; maxBytes?: number }
): Promise<CompressedImageResult> {
  if (!ALLOWED_INPUT_MIMES.has(file.type)) {
    throw new Error("Only JPEG, PNG, and WebP images are supported.");
  }
  if (file.size > 10 * 1024 * 1024) {
    throw new Error("Image file is too large (max 10 MB before compression).");
  }

  const maxDimension = opts?.maxDimension ?? 1200;
  const maxBytes = opts?.maxBytes ?? 300 * 1024;

  const img = await loadImageElement(file);
  let width = img.naturalWidth || img.width;
  let height = img.naturalHeight || img.height;

  if (width > maxDimension || height > maxDimension) {
    const scale = maxDimension / Math.max(width, height);
    width = Math.max(1, Math.round(width * scale));
    height = Math.max(1, Math.round(height * scale));
  }

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    throw new Error("Canvas 2D context unavailable.");
  }
  ctx.drawImage(img, 0, 0, width, height);

  // Prefer WebP when supported by browser canvas, fallback to JPEG
  let mimeType = "image/webp";
  let probe = await canvasToBlob(canvas, mimeType, 0.85);
  if (!probe || probe.type !== "image/webp") {
    mimeType = "image/jpeg";
    probe = await canvasToBlob(canvas, mimeType, 0.85);
  }
  if (!probe) {
    throw new Error("Failed to compress image.");
  }

  let best = probe;
  for (const q of [0.82, 0.72, 0.62, 0.52, 0.42]) {
    if (best.size <= maxBytes) break;
    const candidate = await canvasToBlob(canvas, mimeType, q);
    if (candidate) best = candidate;
  }

  const dataUrl = await blobToDataUrl(best);
  return { blob: best, dataUrl, mimeType: best.type || mimeType };
}
