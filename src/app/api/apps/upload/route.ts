import { NextRequest, NextResponse } from "next/server";
import path from "path";
import { doc, setDoc, serverTimestamp } from "firebase/firestore";
import { db } from "@/lib/firebase";
import {
  CLIENT_CHUNK_BYTES,
  ensureServerFirebaseAuth,
  FIRESTORE_SUB_CHUNK_BYTES,
  sanitizeApkBaseName,
  sanitizeUploadId,
} from "@/lib/apk-storage";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const MAX_CHUNK_BYTES = 16 * 1024 * 1024;
const MAX_CHUNKS = 300; // Up to 600 MB with 2 MB chunks

export async function POST(req: NextRequest) {
  try {
    const formData = await req.formData();
    const chunk = formData.get("chunk");
    const rawUploadId = String(formData.get("uploadId") || "");
    const rawFileName = String(formData.get("fileName") || "");
    const chunkIndex = Number(formData.get("chunkIndex"));
    const totalChunks = Number(formData.get("totalChunks"));
    const totalSizeFromClient = Number(formData.get("totalSize") || 0);

    const uploadId = sanitizeUploadId(rawUploadId);
    if (!uploadId) {
      return NextResponse.json(
        { error: "Invalid upload session identifier." },
        { status: 400 }
      );
    }

    if (!rawFileName.toLowerCase().endsWith(".apk")) {
      return NextResponse.json(
        { error: "Only .apk files are allowed." },
        { status: 400 }
      );
    }

    if (
      !Number.isInteger(chunkIndex) ||
      !Number.isInteger(totalChunks) ||
      totalChunks < 1 ||
      totalChunks > MAX_CHUNKS ||
      chunkIndex < 0 ||
      chunkIndex >= totalChunks
    ) {
      return NextResponse.json(
        { error: "Invalid chunk index or total chunks." },
        { status: 400 }
      );
    }

    if (!(chunk instanceof Blob) || chunk.size === 0) {
      return NextResponse.json(
        { error: "Empty or missing file chunk." },
        { status: 400 }
      );
    }

    if (chunk.size > MAX_CHUNK_BYTES) {
      return NextResponse.json(
        { error: "Chunk size exceeds maximum allowed limit." },
        { status: 413 }
      );
    }

    const safeBase = sanitizeApkBaseName(rawFileName);
    const finalFileName = `${safeBase}_${uploadId}.apk`;
    const buffer = Buffer.from(await chunk.arrayBuffer());

    await ensureServerFirebaseAuth();
    const subChunksPerClientChunk = CLIENT_CHUNK_BYTES / FIRESTORE_SUB_CHUNK_BYTES; // 4
    const baseSubIndex = chunkIndex * subChunksPerClientChunk;
    const subWrites: Promise<void>[] = [];

    let offset = 0;
    let subOffsetIdx = 0;
    while (offset < buffer.length) {
      const sliceEnd = Math.min(buffer.length, offset + FIRESTORE_SUB_CHUNK_BYTES);
      const subBuf = buffer.subarray(offset, sliceEnd);
      const subIndex = baseSubIndex + subOffsetIdx;

      const chunkRef = doc(db, "apk_files", finalFileName, "chunks", String(subIndex));
      subWrites.push(
        setDoc(chunkRef, {
          index: subIndex,
          size: subBuf.length,
          data: subBuf.toString("base64"),
        })
      );

      offset = sliceEnd;
      subOffsetIdx += 1;
    }

    await Promise.all(subWrites);

    if (chunkIndex < totalChunks - 1) {
      return NextResponse.json({
        success: true,
        completed: false,
        chunkIndex,
      });
    }

    const computedSize = (totalChunks - 1) * CLIENT_CHUNK_BYTES + buffer.length;
    const finalFileSize =
      Number.isFinite(totalSizeFromClient) && totalSizeFromClient > 0
        ? totalSizeFromClient
        : computedSize;
    const totalSubChunks = (totalChunks - 1) * subChunksPerClientChunk + subOffsetIdx;
    const originalName = path.basename(rawFileName);

    await setDoc(doc(db, "apk_files", finalFileName), {
      fileName: finalFileName,
      originalName,
      fileSize: finalFileSize,
      totalSubChunks,
      chunkSize: FIRESTORE_SUB_CHUNK_BYTES,
      createdAt: serverTimestamp(),
    });

    return NextResponse.json({
      success: true,
      completed: true,
      fileName: finalFileName,
      originalName,
      fileSize: finalFileSize,
      downloadPath: `/api/apps/apk/${encodeURIComponent(finalFileName)}`,
    });
  } catch (err: any) {
    console.error("APK upload failed:", err);
    return NextResponse.json(
      { error: err?.message || "Failed to process APK upload." },
      { status: 500 }
    );
  }
}
