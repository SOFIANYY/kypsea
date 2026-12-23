const JPEG = "image/jpeg";
const MAX_EDGE = 1920;

function loadImage(url: string) {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("decode"));
    image.src = url;
  });
}

/** iPhone photos arrive as HEIC. Browsers that can read them (Safari) are turned into JPEG here. */
export async function uploadableImage(file: File) {
  if (file.type === JPEG || file.type === "image/png" || file.type === "image/webp") return file;
  const url = URL.createObjectURL(file);
  try {
    const image = await loadImage(url);
    const scale = Math.min(1, MAX_EDGE / Math.max(image.width, image.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(image.width * scale));
    canvas.height = Math.max(1, Math.round(image.height * scale));
    const context = canvas.getContext("2d");
    if (!context) return file;
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, JPEG, 0.82));
    if (!blob) return file;
    const name = file.name.replace(/\.[^.]+$/, "") || "photo";
    return new File([blob], `${name}.jpg`, { type: JPEG });
  } catch {
    return file;
  } finally {
    URL.revokeObjectURL(url);
  }
}
