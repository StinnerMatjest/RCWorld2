/** The part of a photo to keep, as fractions (0 to 1) of the photo as it is shown. */
export type CropRect = { x: number; y: number; w: number; h: number };

/** Formats the cropper can show and cut (not HEIC, which browsers cannot draw, and not animated GIFs). */
const CROPPABLE_FILE = /^image\/(jpeg|png|webp|avif)$/i;
export const canCropFile = (file: File): boolean => CROPPABLE_FILE.test(file.type);

const JPEG_QUALITY = 0.95;

/** A crop is always saved as a new JPEG named after the photo. */
function croppedName(name: string): string {
  return `${name.replace(/\.[^.]+$/, "")}-crop.jpg`;
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("The photo could not be read."));
    img.src = src;
  });
}

/** A photo picked from the device is cut in the browser: nothing is uploaded until the crop is saved. */
async function cutFile(file: File, rect: CropRect): Promise<File> {
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await loadImage(objectUrl);
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(rect.w * img.naturalWidth));
    canvas.height = Math.max(1, Math.round(rect.h * img.naturalHeight));
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Cropping is not available in this browser.");
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, rect.x * img.naturalWidth, rect.y * img.naturalHeight, rect.w * img.naturalWidth, rect.h * img.naturalHeight, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", JPEG_QUALITY));
    if (!blob) throw new Error("The crop could not be made.");
    return new File([blob], croppedName(file.name), { type: "image/jpeg" });
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

/** A photo already on R2 is cut by the server (the bucket does not allow the live site to read it into a canvas). */
async function cutStoredPhoto(url: string, rect: CropRect): Promise<File> {
  const res = await fetch("/api/images/crop", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ url, ...rect }),
  });
  if (!res.ok) throw new Error("The crop could not be made.");
  const name = decodeURIComponent(url.split("/").pop() ?? "photo.jpg");
  return new File([await res.blob()], croppedName(name), { type: "image/jpeg" });
}

/** The cropped part of a photo (a picked file or the URL of a stored photo) as a new JPEG file, ready for /api/upload. */
export function cutPhoto(source: File | string, rect: CropRect): Promise<File> {
  return typeof source === "string" ? cutStoredPhoto(source, rect) : cutFile(source, rect);
}
