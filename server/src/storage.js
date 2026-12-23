import fs from "node:fs/promises";
import path from "node:path";
import { randomBytes } from "node:crypto";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

export const UPLOAD_DIR = process.env.UPLOAD_DIR
  ? path.resolve(process.env.UPLOAD_DIR)
  : path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "uploads");

const TYPES = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};

const CHAT_FILES = {
  "application/pdf": "pdf",
  "text/plain": "txt",
  "application/zip": "zip",
  "application/x-zip-compressed": "zip",
  "application/msword": "doc",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "docx",
  "application/vnd.ms-excel": "xls",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": "xlsx",
};

const MAX_WIDTH = 1920;
const MAX_HEIGHT = 1080;

export function extensionFor(mime) {
  if (TYPES[mime]) return TYPES[mime];
  // iPhones sometimes send HEIC or no type at all after the gallery picker.
  if (!mime || mime === "application/octet-stream" || mime.startsWith("image/")) return "jpg";
  return null;
}

export function chatFileExtension(mime) {
  if (TYPES[mime]) return TYPES[mime];
  return CHAT_FILES[mime] || null;
}

function startsWith(buffer, bytes) {
  if (buffer.length < bytes.length) return false;
  return bytes.every((byte, index) => buffer[index] === byte);
}

/** The declared type has to match the file contents. The client-supplied label is not enough. */
export function chatBytesMatch(mime, buffer) {
  if (!buffer?.length) return false;
  if (TYPES[mime]) return true;
  if (mime === "application/pdf") return buffer.subarray(0, 5).toString("latin1") === "%PDF-";
  if (mime === "application/zip" || mime === "application/x-zip-compressed") return startsWith(buffer, [0x50, 0x4b, 0x03, 0x04]);
  if (
    mime === "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
    || mime === "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
  ) {
    return startsWith(buffer, [0x50, 0x4b, 0x03, 0x04]);
  }
  if (mime === "application/msword" || mime === "application/vnd.ms-excel") {
    return startsWith(buffer, [0xd0, 0xcf, 0x11, 0xe0]);
  }
  if (mime === "text/plain") {
    if (buffer.includes(0)) return false;
    if (startsWith(buffer, [0x50, 0x4b]) || startsWith(buffer, [0x4d, 0x5a]) || startsWith(buffer, [0xd0, 0xcf, 0x11, 0xe0])) {
      return false;
    }
    if (buffer.subarray(0, 5).toString("latin1") === "%PDF-") return false;
    try {
      new TextDecoder("utf-8", { fatal: true }).decode(buffer);
      return true;
    } catch {
      return false;
    }
  }
  return false;
}

export function safeOriginalName(name) {
  return String(name || "file").replace(/[/\\]/g, "").trim().slice(0, 180) || "file";
}

function localHostname(hostname) {
  return hostname === "localhost"
    || hostname === "127.0.0.1"
    || /^10\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(hostname)
    || /^192\.168\.\d{1,3}\.\d{1,3}$/.test(hostname)
    || /^172\.(1[6-9]|2\d|3[0-1])\.\d{1,3}\.\d{1,3}$/.test(hostname);
}

export function publicBase(req) {
  const host = String(req.get("host") || "");
  const hostname = host.split(":")[0].replace(/^\[|\]$/g, "");
  if (host && localHostname(hostname)) return `http://${host}`;
  const configured = String(process.env.PUBLIC_API_URL || "").replace(/\/$/, "");
  if (configured) return configured;
  return `http://127.0.0.1:${process.env.PORT || 4000}`;
}

export function photoUrl(req, filename) {
  return `${publicBase(req)}/uploads/${filename}`;
}

export async function compressPhoto(buffer) {
  try {
    return await sharp(buffer)
      .rotate()
      .resize(MAX_WIDTH, MAX_HEIGHT, { fit: "inside", withoutEnlargement: true })
      .jpeg({ quality: 82, mozjpeg: true })
      .toBuffer();
  } catch (err) {
    console.error("photo decode", err.message);
    return null;
  }
}

export async function writePhoto(kind, ownerId, buffer) {
  const filename = `${kind}/${ownerId}/${randomBytes(12).toString("hex")}.jpg`;
  const full = path.join(UPLOAD_DIR, filename);
  await fs.mkdir(path.dirname(full), { recursive: true });
  await fs.writeFile(full, buffer);
  return filename;
}

export async function savePhoto(kind, ownerId, buffer) {
  const processed = await compressPhoto(buffer);
  if (!processed) return null;
  return writePhoto(kind, ownerId, processed);
}

export async function saveChatFile(userId, file) {
  const mime = file.mimetype;
  if (!chatBytesMatch(mime, file.buffer)) return null;
  if (TYPES[mime]) {
    const processed = await compressPhoto(file.buffer);
    if (!processed) return null;
    return {
      filename: await writePhoto("chat", userId, processed),
      mimeType: "image/jpeg",
      sizeBytes: processed.length,
      originalName: safeOriginalName(file.originalname),
    };
  }
  const ext = CHAT_FILES[mime];
  if (!ext) return null;
  const filename = `chat/${userId}/${randomBytes(12).toString("hex")}.${ext}`;
  const full = path.join(UPLOAD_DIR, filename);
  await fs.mkdir(path.dirname(full), { recursive: true });
  await fs.writeFile(full, file.buffer);
  return {
    filename,
    mimeType: mime,
    sizeBytes: file.size || file.buffer.length,
    originalName: safeOriginalName(file.originalname),
  };
}

export async function saveAvatar(userId, buffer) {
  try {
    const processed = await sharp(buffer)
      .rotate()
      .resize(1080, 1080, { fit: "cover", position: "attention" })
      .jpeg({ quality: 82, mozjpeg: true })
      .toBuffer();
    return writePhoto("avatars", userId, processed);
  } catch {
    return null;
  }
}

export async function deletePhotoFile(filename) {
  if (!filename || filename.includes("..")) return;
  await fs.unlink(path.join(UPLOAD_DIR, filename)).catch(() => {});
}
