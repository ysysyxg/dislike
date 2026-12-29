export interface CompressedImage {
  dataUrl: string;
  mimeType: string;
  base64: string;
}

const ALLOWED_IMAGE_TYPES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/gif",
]);

export async function compressImageToBase64(
  file: File,
  maxDimension = 1600,
  quality = 0.85
): Promise<CompressedImage> {
  if (!file.type || !file.type.startsWith("image/")) {
    throw new Error("请选择图片文件（支持 PNG、JPG、WebP 等格式）。");
  }
  if (file.size > 12 * 1024 * 1024) {
    throw new Error("图片太大（超过 12MB），请截图或压缩后再试。");
  }

  const rawDataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ""));
    reader.onerror = () => reject(new Error("读取图片失败，请重试。"));
    reader.readAsDataURL(file);
  });

  // Load into Image so we can downscale large mobile screenshots cleanly
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error("图片解析失败，请换一张图片。"));
    el.src = rawDataUrl;
  });

  const { naturalWidth: w, naturalHeight: h } = img;
  const shouldResize = w > maxDimension || h > maxDimension;

  // Keep PNG as JPEG when resized for fast uploads and smaller payloads
  if (!shouldResize && ALLOWED_IMAGE_TYPES.has(file.type) && file.size <= 1.5 * 1024 * 1024) {
    const commaIdx = rawDataUrl.indexOf(",");
    return {
      dataUrl: rawDataUrl,
      mimeType: file.type,
      base64: commaIdx >= 0 ? rawDataUrl.slice(commaIdx + 1) : rawDataUrl,
    };
  }

  const scale = shouldResize ? Math.min(maxDimension / w, maxDimension / h) : 1;
  const targetW = Math.max(1, Math.round(w * scale));
  const targetH = Math.max(1, Math.round(h * scale));

  const canvas = document.createElement("canvas");
  canvas.width = targetW;
  canvas.height = targetH;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    const commaIdx = rawDataUrl.indexOf(",");
    return {
      dataUrl: rawDataUrl,
      mimeType: ALLOWED_IMAGE_TYPES.has(file.type) ? file.type : "image/jpeg",
      base64: commaIdx >= 0 ? rawDataUrl.slice(commaIdx + 1) : rawDataUrl,
    };
  }

  ctx.fillStyle = "#FFFFFF";
  ctx.fillRect(0, 0, targetW, targetH);
  ctx.drawImage(img, 0, 0, targetW, targetH);

  const outputMime = "image/jpeg";
  const compressedDataUrl = canvas.toDataURL(outputMime, quality);
  const commaIdx = compressedDataUrl.indexOf(",");
  return {
    dataUrl: compressedDataUrl,
    mimeType: outputMime,
    base64: commaIdx >= 0 ? compressedDataUrl.slice(commaIdx + 1) : compressedDataUrl,
  };
}
