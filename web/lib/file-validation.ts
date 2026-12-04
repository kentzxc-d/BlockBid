export type UploadKind = "avatar" | "kyc";

export interface FileValidationResult {
  ok: boolean;
  error?: string;
}

const UPLOAD_POLICIES: Record<
  UploadKind,
  { maxBytes: number; allowedExts: string[]; allowedMimes: string[] }
> = {
  avatar: {
    maxBytes: 5 * 1024 * 1024,
    allowedExts: ["png", "jpg", "jpeg", "webp"],
    allowedMimes: ["image/png", "image/jpeg", "image/webp"],
  },
  kyc: {
    maxBytes: 10 * 1024 * 1024,
    allowedExts: ["pdf", "png", "jpg", "jpeg"],
    allowedMimes: ["application/pdf", "image/png", "image/jpeg"],
  },
};

type DetectedType = "png" | "jpeg" | "webp" | "pdf";

function detectMagicType(bytes: Uint8Array): DetectedType | null {
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return "png";
  }

  // JPEG: FF D8 FF
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return "jpeg";
  }

  // WEBP: "RIFF" (0..3) and "WEBP" (8..11)
  if (
    bytes.length >= 12 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return "webp";
  }

  // PDF: 25 50 44 46 ("%PDF")
  if (
    bytes.length >= 4 &&
    bytes[0] === 0x25 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x44 &&
    bytes[3] === 0x46
  ) {
    return "pdf";
  }

  return null;
}

const EXT_TO_TYPE: Record<string, DetectedType> = {
  png: "png",
  jpg: "jpeg",
  jpeg: "jpeg",
  webp: "webp",
  pdf: "pdf",
};

const MIME_TO_TYPE: Record<string, DetectedType> = {
  "image/png": "png",
  "image/jpeg": "jpeg",
  "image/webp": "webp",
  "application/pdf": "pdf",
};

/**
 * Validates an uploaded file's size, extension, MIME type, and leading magic bytes.
 */
export async function validateUploadFile(
  file: File,
  kind: UploadKind,
): Promise<FileValidationResult> {
  if (!file || file.size <= 0) {
    return { ok: false, error: "File is empty." };
  }

  const policy = UPLOAD_POLICIES[kind];
  if (file.size > policy.maxBytes) {
    const maxMb = Math.round(policy.maxBytes / (1024 * 1024));
    return { ok: false, error: `File exceeds maximum size of ${maxMb}MB.` };
  }

  const ext = file.name.split(".").pop()?.toLowerCase() ?? "";
  if (!policy.allowedExts.includes(ext)) {
    return {
      ok: false,
      error: `Invalid file extension. Allowed: ${policy.allowedExts.join(", ")}.`,
    };
  }

  if (file.type && !policy.allowedMimes.includes(file.type)) {
    return {
      ok: false,
      error: `Invalid file MIME type (${file.type}).`,
    };
  }

  const headerBytes = new Uint8Array(await file.slice(0, 12).arrayBuffer());
  const detected = detectMagicType(headerBytes);
  if (!detected) {
    return { ok: false, error: "File content does not match an allowed file signature." };
  }

  if (EXT_TO_TYPE[ext] !== detected) {
    return { ok: false, error: "File signature does not match its extension." };
  }

  if (file.type && MIME_TO_TYPE[file.type] !== detected) {
    return { ok: false, error: "File signature does not match its declared MIME type." };
  }

  return { ok: true };
}
