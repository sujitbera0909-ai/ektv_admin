import { NextRequest, NextResponse } from "next/server";
import fs from "fs";
import path from "path";
import { Readable } from "stream";
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  writeBatch,
} from "firebase/firestore";
import { db } from "@/lib/firebase";
import {
  ensureServerFirebaseAuth,
  getApkStorageDir,
  isSafeStoredApkName,
} from "@/lib/apk-storage";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

interface ApkManifest {
  fileName: string;
  originalName?: string;
  fileSize: number;
  totalSubChunks: number;
}

function buildDownloadHeaders(
  downloadName: string,
  extra?: Record<string, string>
): Record<string, string> {
  const safeHeaderName = downloadName.replace(/["\\\r\n]/g, "_");
  return {
    "Content-Type": "application/vnd.android.package-archive",
    "Content-Disposition": `attachment; filename="${safeHeaderName}"`,
    "Accept-Ranges": "bytes",
    "Cache-Control": "public, max-age=3600",
    ...extra,
  };
}

function serveDiskRangeOrFull(
  req: NextRequest,
  filePath: string,
  fileSize: number,
  downloadName: string
): NextResponse {
  const rangeHeader = req.headers.get("range");
  const commonHeaders = buildDownloadHeaders(downloadName);

  if (rangeHeader) {
    const match = rangeHeader.match(/bytes=(\d*)-(\d*)/);
    if (match) {
      const start = match[1] ? parseInt(match[1], 10) : 0;
      const end = match[2]
        ? Math.min(parseInt(match[2], 10), fileSize - 1)
        : fileSize - 1;

      if (start >= 0 && start < fileSize && end >= start) {
        const chunkSize = end - start + 1;
        const nodeStream = fs.createReadStream(filePath, { start, end });
        const webStream = Readable.toWeb(nodeStream) as unknown as BodyInit;

        return new NextResponse(webStream, {
          status: 206,
          headers: {
            ...commonHeaders,
            "Content-Range": `bytes ${start}-${end}/${fileSize}`,
            "Content-Length": String(chunkSize),
          },
        });
      }
    }
  }

  const nodeStream = fs.createReadStream(filePath);
  const webStream = Readable.toWeb(nodeStream) as unknown as BodyInit;

  return new NextResponse(webStream, {
    status: 200,
    headers: {
      ...commonHeaders,
      "Content-Length": String(fileSize),
    },
  });
}

async function fetchChunkBuffer(filename: string, index: number): Promise<Buffer> {
  const snap = await getDoc(
    doc(db, "apk_files", filename, "chunks", String(index))
  );
  if (!snap.exists()) {
    throw new Error(`Missing APK chunk ${index}`);
  }
  const base64Data = snap.data()?.data;
  if (typeof base64Data !== "string") {
    throw new Error(`Corrupted APK chunk ${index}`);
  }
  return Buffer.from(base64Data, "base64");
}

async function materializeApkToDisk(
  filename: string,
  totalSubChunks: number,
  targetPath: string
): Promise<void> {
  const tempPath = `${targetPath}.cache_${Date.now()}`;
  const writeStream = fs.createWriteStream(tempPath);

  try {
    const batchSize = 10;
    for (let i = 0; i < totalSubChunks; i += batchSize) {
      const indices: number[] = [];
      for (let j = i; j < Math.min(totalSubChunks, i + batchSize); j++) {
        indices.push(j);
      }
      const buffers = await Promise.all(
        indices.map((idx) => fetchChunkBuffer(filename, idx))
      );
      for (const buf of buffers) {
        if (!writeStream.write(buf)) {
          await new Promise<void>((resolve) =>
            writeStream.once("drain", () => resolve())
          );
        }
      }
    }
    await new Promise<void>((resolve, reject) => {
      writeStream.end((err?: Error | null) => (err ? reject(err) : resolve()));
    });
    await fs.promises.rename(tempPath, targetPath);
  } catch (err) {
    writeStream.destroy();
    await fs.promises.unlink(tempPath).catch(() => {});
    throw err;
  }
}

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ filename: string }> }
) {
  try {
    const { filename: rawFilename } = await context.params;
    const filename = decodeURIComponent(rawFilename || "");

    if (!isSafeStoredApkName(filename)) {
      return NextResponse.json({ error: "Invalid APK filename." }, { status: 400 });
    }

    let filePath: string | null = null;
    try {
      const storageDir = await getApkStorageDir();
      filePath = path.join(storageDir, filename);
      const stat = await fs.promises.stat(filePath);
      if (stat.isFile() && stat.size > 0) {
        return serveDiskRangeOrFull(req, filePath, stat.size, filename);
      }
    } catch {
      // Cache miss or disk unavailable - serve directly from Firestore
    }

    await ensureServerFirebaseAuth();
    const manifestSnap = await getDoc(doc(db, "apk_files", filename));
    if (!manifestSnap.exists()) {
      return NextResponse.json(
        { error: "APK file not found." },
        { status: 404 }
      );
    }

    const manifest = manifestSnap.data() as ApkManifest;
    const totalSubChunks = Number(manifest.totalSubChunks || 0);
    const fileSize = Number(manifest.fileSize || 0);
    const downloadName = manifest.originalName || filename;

    if (totalSubChunks <= 0 || fileSize <= 0) {
      return NextResponse.json(
        { error: "APK file not found." },
        { status: 404 }
      );
    }

    if (req.headers.get("range") && filePath) {
      try {
        await materializeApkToDisk(filename, totalSubChunks, filePath);
        const stat = await fs.promises.stat(filePath);
        return serveDiskRangeOrFull(req, filePath, stat.size, downloadName);
      } catch {
        // Fallback to direct streaming if disk cache fails
      }
    }

    let cacheStream: fs.WriteStream | null = null;
    let tempCachePath: string | null = null;
    if (filePath) {
      try {
        tempCachePath = `${filePath}.cache_${Date.now()}`;
        cacheStream = fs.createWriteStream(tempCachePath);
        cacheStream.on("error", () => {
          cacheStream = null;
        });
      } catch {
        cacheStream = null;
      }
    }

    let cancelled = false;
    const webStream = new ReadableStream<Uint8Array>({
      async start(controller) {
        try {
          const batchSize = 10;
          for (let i = 0; i < totalSubChunks; i += batchSize) {
            if (cancelled) break;
            const indices: number[] = [];
            for (let j = i; j < Math.min(totalSubChunks, i + batchSize); j++) {
              indices.push(j);
            }
            const buffers = await Promise.all(
              indices.map((idx) => fetchChunkBuffer(filename, idx))
            );
            for (const buf of buffers) {
              if (cancelled) break;
              controller.enqueue(new Uint8Array(buf));
              try {
                cacheStream?.write(buf);
              } catch {
                // ignore optional cache write failures
              }
            }
          }

          if (!cancelled) {
            controller.close();
            if (cacheStream && tempCachePath && filePath) {
              const target = filePath;
              const tmp = tempCachePath;
              cacheStream.end(() => {
                fs.promises.rename(tmp, target).catch(() => {
                  fs.promises.unlink(tmp).catch(() => {});
                });
              });
            }
          }
        } catch (err) {
          cacheStream?.destroy();
          if (tempCachePath) {
            fs.promises.unlink(tempCachePath).catch(() => {});
          }
          controller.error(err);
        }
      },
      cancel() {
        cancelled = true;
        cacheStream?.destroy();
        if (tempCachePath) {
          fs.promises.unlink(tempCachePath).catch(() => {});
        }
      },
    });

    return new NextResponse(webStream as unknown as BodyInit, {
      status: 200,
      headers: buildDownloadHeaders(downloadName, {
        "Content-Length": String(fileSize),
      }),
    });
  } catch (err) {
    console.error("APK download error:", err);
    return NextResponse.json(
      { error: "Failed to serve APK file." },
      { status: 500 }
    );
  }
}

export async function HEAD(
  _req: NextRequest,
  context: { params: Promise<{ filename: string }> }
) {
  try {
    const { filename: rawFilename } = await context.params;
    const filename = decodeURIComponent(rawFilename || "");

    if (!isSafeStoredApkName(filename)) {
      return new NextResponse(null, { status: 400 });
    }

    try {
      const storageDir = await getApkStorageDir();
      const filePath = path.join(storageDir, filename);
      const stat = await fs.promises.stat(filePath);
      if (stat.isFile() && stat.size > 0) {
        return new NextResponse(null, {
          status: 200,
          headers: buildDownloadHeaders(filename, {
            "Content-Length": String(stat.size),
          }),
        });
      }
    } catch {
      // check Firestore
    }

    await ensureServerFirebaseAuth();
    const manifestSnap = await getDoc(doc(db, "apk_files", filename));
    if (!manifestSnap.exists()) {
      return new NextResponse(null, { status: 404 });
    }

    const manifest = manifestSnap.data() as ApkManifest;
    return new NextResponse(null, {
      status: 200,
      headers: buildDownloadHeaders(manifest.originalName || filename, {
        "Content-Length": String(manifest.fileSize || 0),
      }),
    });
  } catch {
    return new NextResponse(null, { status: 500 });
  }
}

export async function DELETE(
  _req: NextRequest,
  context: { params: Promise<{ filename: string }> }
) {
  try {
    const { filename: rawFilename } = await context.params;
    const filename = decodeURIComponent(rawFilename || "");

    if (!isSafeStoredApkName(filename)) {
      return NextResponse.json({ error: "Invalid APK filename." }, { status: 400 });
    }

    try {
      const storageDir = await getApkStorageDir();
      const filePath = path.join(storageDir, filename);
      await fs.promises.unlink(filePath).catch(() => {});
    } catch {
      // ignore local disk error
    }

    try {
      await ensureServerFirebaseAuth();
      const chunksSnap = await getDocs(
        collection(db, "apk_files", filename, "chunks")
      );
      const docs = chunksSnap.docs;
      for (let i = 0; i < docs.length; i += 400) {
        const batch = writeBatch(db);
        docs.slice(i, i + 400).forEach((d) => batch.delete(d.ref));
        await batch.commit();
      }
      await deleteDoc(doc(db, "apk_files", filename));
    } catch (cloudErr) {
      console.warn("Firestore APK cleanup warning:", cloudErr);
    }

    return NextResponse.json({ success: true });
  } catch (err) {
    console.error("APK delete error:", err);
    return NextResponse.json(
      { error: "Failed to delete APK file." },
      { status: 500 }
    );
  }
}
