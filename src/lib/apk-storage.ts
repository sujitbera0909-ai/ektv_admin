import fs from "fs";
import path from "path";
import { signInAnonymously } from "firebase/auth";
import { auth } from "@/lib/firebase";

const PRIMARY_APK_DIR = path.join(process.cwd(), "uploads", "apks");
const FALLBACK_APK_DIR = path.join("/tmp", "gramin-tv-apks");

export const FIRESTORE_SUB_CHUNK_BYTES = 512 * 1024; // 512 KB binary (~683 KB base64, safe under 1 MB doc limit)
export const CLIENT_CHUNK_BYTES = 4 * FIRESTORE_SUB_CHUNK_BYTES; // 2 MB exact multiple

let resolvedApkDir: string | null = null;
let serverAuthPromise: Promise<void> | null = null;

export async function ensureServerFirebaseAuth(): Promise<void> {
  if (auth.currentUser) return;
  if (!serverAuthPromise) {
    serverAuthPromise = signInAnonymously(auth)
      .then(() => {})
      .finally(() => {
        serverAuthPromise = null;
      });
  }
  await serverAuthPromise;
}

export async function getApkStorageDir(): Promise<string> {
  if (resolvedApkDir) {
    try {
      await fs.promises.mkdir(resolvedApkDir, { recursive: true });
      return resolvedApkDir;
    } catch {
      resolvedApkDir = null;
    }
  }

  try {
    await fs.promises.mkdir(PRIMARY_APK_DIR, { recursive: true });
    await fs.promises.access(PRIMARY_APK_DIR, fs.constants.W_OK);
    resolvedApkDir = PRIMARY_APK_DIR;
    return PRIMARY_APK_DIR;
  } catch {
    await fs.promises.mkdir(FALLBACK_APK_DIR, { recursive: true });
    resolvedApkDir = FALLBACK_APK_DIR;
    return FALLBACK_APK_DIR;
  }
}

export function sanitizeUploadId(uploadId: string): string | null {
  const cleaned = (uploadId || "").trim();
  if (!/^[a-zA-Z0-9_-]{6,64}$/.test(cleaned)) {
    return null;
  }
  return cleaned;
}

export function sanitizeApkBaseName(fileName: string): string {
  const base = path.basename(fileName || "app.apk").replace(/\.apk$/i, "");
  const safe = base.replace(/[^a-zA-Z0-9._-]+/g, "_").replace(/^_+|_+$/g, "");
  return (safe || "gramin_tv_app").slice(0, 60);
}

export function isSafeStoredApkName(fileName: string): boolean {
  if (!fileName || fileName.includes("..") || fileName.includes("/") || fileName.includes("\\")) {
    return false;
  }
  return /^[a-zA-Z0-9._-]+\.apk$/i.test(fileName) && fileName.length <= 160;
}
