"use client";

import { useEffect, useRef, useState } from "react";
import { Shell } from "@/components/layout/Shell";
import {
  Plus,
  Smartphone,
  Download,
  Trash2,
  Edit2,
  Loader2,
  Globe,
  X,
  Upload,
  Image as ImageIcon,
  AlertCircle,
  Copy,
  Check,
  Link2,
  FileArchive,
  CheckCircle2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent, CardHeader, CardTitle, CardFooter } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
  DialogDescription,
} from "@/components/ui/dialog";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { db } from "@/lib/firebase";
import {
  collection,
  onSnapshot,
  addDoc,
  deleteDoc,
  doc,
  updateDoc,
  serverTimestamp,
  query,
  writeBatch,
  getDocs,
} from "firebase/firestore";
import { AppRecord } from "@/types";
import { useToast } from "@/hooks/use-toast";
import { useAuth } from "@/hooks/use-auth";
import { cn } from "@/lib/utils";
import { errorEmitter } from "@/firebase/error-emitter";
import { FirestorePermissionError } from "@/firebase/errors";
import { normalizeImageUrl, processImageFile } from "@/lib/image-utils";

const CHUNK_SIZE_BYTES = 4 * 512 * 1024; // 2 MB chunks (exact 4x512KB Firestore sub-chunk multiple)
const MAX_APK_BYTES = 200 * 1024 * 1024;

function formatFileSize(bytes?: number): string {
  if (!bytes || bytes <= 0) return "";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

function resolveAppDownloadUrl(url: string): string {
  const trimmed = (url || "").trim();
  if (!trimmed) return "";
  const apiMatch = trimmed.match(/(\/api\/apps\/apk\/[^/?#]+\.apk)/i);
  if (apiMatch && apiMatch[1]) {
    if (typeof window !== "undefined") {
      return `${window.location.origin}${apiMatch[1]}`;
    }
    return apiMatch[1];
  }
  if (typeof window !== "undefined" && trimmed.startsWith("/")) {
    return `${window.location.origin}${trimmed}`;
  }
  return trimmed;
}

function extractLocalApkFilename(url: string): string | null {
  const match = (url || "").match(/\/api\/apps\/apk\/([^/?#]+\.apk)/i);
  if (!match || !match[1]) return null;
  try {
    return decodeURIComponent(match[1]);
  } catch {
    return match[1];
  }
}

function AppLogoDisplay({
  url,
  name,
  className,
}: {
  url?: string;
  name: string;
  className?: string;
}) {
  const [error, setError] = useState(false);
  const normalized = normalizeImageUrl(url);

  useEffect(() => {
    setError(false);
  }, [url]);

  if (!normalized || error) {
    const initials = name ? name.trim().slice(0, 2).toUpperCase() : "";
    return (
      <div
        className={cn(
          "w-full h-full flex items-center justify-center bg-primary/15 text-primary rounded-xl font-black text-sm select-none",
          className
        )}
      >
        {initials || <Smartphone className="w-6 h-6 text-muted-foreground" />}
      </div>
    );
  }

  return (
    <img
      src={normalized}
      alt={name}
      referrerPolicy="no-referrer"
      onError={() => setError(true)}
      className={cn("max-w-full max-h-full object-contain", className)}
    />
  );
}

export default function AppsPage() {
  const { user: currentUser, isLoading: isAuthLoading } = useAuth();
  const [apps, setApps] = useState<AppRecord[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [isDeletingAll, setIsDeletingAll] = useState(false);
  const [editingApp, setEditingApp] = useState<AppRecord | null>(null);
  const [appToDelete, setAppToDelete] = useState<AppRecord | null>(null);
  const [isConfirmClearOpen, setIsConfirmClearOpen] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [missingApkIds, setMissingApkIds] = useState<Record<string, boolean>>({});

  const [formName, setFormName] = useState("");
  const [formVersion, setFormVersion] = useState("");
  const [formLogo, setFormLogo] = useState("");
  const [formLink, setFormLink] = useState("");
  const [formFileName, setFormFileName] = useState("");
  const [formFileSize, setFormFileSize] = useState<number>(0);
  const [formSourceType, setFormSourceType] = useState<"UPLOADED" | "LINK">("LINK");

  const [isUploadingLogo, setIsUploadingLogo] = useState(false);
  const [previewError, setPreviewError] = useState(false);

  const [isUploadingApk, setIsUploadingApk] = useState(false);
  const [apkUploadProgress, setApkUploadProgress] = useState(0);
  const [apkUploadedBytes, setApkUploadedBytes] = useState(0);
  const [apkTotalBytes, setApkTotalBytes] = useState(0);
  const abortUploadRef = useRef<AbortController | null>(null);

  const { toast } = useToast();

  useEffect(() => {
    if (isAuthLoading || !currentUser) return;

    const q = query(collection(db, "apps"));
    const unsub = onSnapshot(q, (snap) => {
      const data = snap.docs.map((d) => ({ id: d.id, ...d.data() } as AppRecord));
      data.sort((a, b) => (b.createdAt?.seconds || 0) - (a.createdAt?.seconds || 0));
      setApps(data);
      setIsLoading(false);

      // Check hosted APK availability so stale pre-cloud cards prompt re-upload
      data.forEach(async (item) => {
        const resolved = resolveAppDownloadUrl(item.downloadUrl);
        if (!resolved.includes("/api/apps/apk/")) return;
        try {
          const res = await fetch(resolved, { method: "HEAD" });
          setMissingApkIds((prev) => ({ ...prev, [item.id]: !res.ok }));
        } catch {
          // ignore network check failures
        }
      });
    });

    return unsub;
  }, [currentUser, isAuthLoading]);

  const handleCopyLink = async (link: string, key: string) => {
    const resolved = resolveAppDownloadUrl(link);
    if (!resolved) return;
    let copied = false;
    try {
      await navigator.clipboard.writeText(resolved);
      copied = true;
    } catch {
      try {
        const textarea = document.createElement("textarea");
        textarea.value = resolved;
        textarea.style.position = "fixed";
        textarea.style.opacity = "0";
        document.body.appendChild(textarea);
        textarea.select();
        copied = document.execCommand("copy");
        document.body.removeChild(textarea);
      } catch {
        copied = false;
      }
    }

    if (copied) {
      setCopiedId(key);
      toast({ title: "APK Link Copied", description: resolved });
      setTimeout(() => {
        setCopiedId((prev) => (prev === key ? null : prev));
      }, 2000);
    } else {
      toast({
        variant: "destructive",
        title: "Copy Failed",
        description: "Please select and copy the link manually.",
      });
    }
  };

  const handleDownloadApk = async (app: AppRecord) => {
    const resolvedUrl = resolveAppDownloadUrl(app.downloadUrl);
    if (!resolvedUrl) return;

    const isLocalHosted = resolvedUrl.includes("/api/apps/apk/");
    if (isLocalHosted) {
      try {
        const res = await fetch(resolvedUrl, { method: "HEAD" });
        if (!res.ok) {
          toast({
            variant: "destructive",
            title: "APK File Not Found",
            description: isSuperAdmin
              ? "Please click Edit and re-upload this .apk file to save it permanently to cloud storage."
              : "This APK file needs to be re-uploaded by Super Admin.",
          });
          return;
        }
      } catch {
        // proceed with browser download if HEAD check fails transiently
      }
    }

    const link = document.createElement("a");
    link.href = resolvedUrl;
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    link.download = app.fileName || `${app.name}.apk`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const handleLogoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      setIsUploadingLogo(true);
      setPreviewError(false);
      const dataUrl = await processImageFile(file);
      setFormLogo(dataUrl);
      toast({ title: "Logo Attached", description: "Image file processed successfully." });
    } catch (err: any) {
      toast({ variant: "destructive", title: "Upload Failed", description: err.message || "Could not process image" });
    } finally {
      setIsUploadingLogo(false);
      e.target.value = "";
    }
  };

  const handleApkUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;

    if (!file.name.toLowerCase().endsWith(".apk")) {
      toast({
        variant: "destructive",
        title: "Invalid File",
        description: "Please select a valid .apk file.",
      });
      return;
    }

    if (file.size > MAX_APK_BYTES) {
      toast({
        variant: "destructive",
        title: "File Too Large",
        description: "Maximum APK file size is 200 MB.",
      });
      return;
    }

    const controller = new AbortController();
    abortUploadRef.current = controller;

    const uploadId = `apk_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    const totalChunks = Math.max(1, Math.ceil(file.size / CHUNK_SIZE_BYTES));

    setIsUploadingApk(true);
    setApkUploadProgress(0);
    setApkUploadedBytes(0);
    setApkTotalBytes(file.size);

    try {
      let finalResult: {
        fileName: string;
        originalName: string;
        fileSize: number;
        downloadPath: string;
      } | null = null;

      for (let chunkIndex = 0; chunkIndex < totalChunks; chunkIndex++) {
        if (controller.signal.aborted) {
          throw new Error("Upload cancelled");
        }

        const start = chunkIndex * CHUNK_SIZE_BYTES;
        const end = Math.min(file.size, start + CHUNK_SIZE_BYTES);
        const chunkBlob = file.slice(start, end);

        const body = new FormData();
        body.append("chunk", chunkBlob, file.name);
        body.append("uploadId", uploadId);
        body.append("chunkIndex", String(chunkIndex));
        body.append("totalChunks", String(totalChunks));
        body.append("totalSize", String(file.size));
        body.append("fileName", file.name);

        const res = await fetch("/api/apps/upload", {
          method: "POST",
          body,
          signal: controller.signal,
        });

        const json = await res.json();
        if (!res.ok || !json.success) {
          throw new Error(json.error || "APK chunk upload failed");
        }

        setApkUploadedBytes(end);
        setApkUploadProgress(Math.round(((chunkIndex + 1) / totalChunks) * 100));

        if (json.completed) {
          finalResult = json;
        }
      }

      if (!finalResult?.downloadPath) {
        throw new Error("Upload finished without a download link.");
      }

      const fullDownloadUrl =
        typeof window !== "undefined"
          ? `${window.location.origin}${finalResult.downloadPath}`
          : finalResult.downloadPath;

      setFormLink(fullDownloadUrl);
      setFormFileName(finalResult.originalName || file.name);
      setFormFileSize(finalResult.fileSize || file.size);
      setFormSourceType("UPLOADED");

      if (!formName.trim()) {
        const autoName = file.name.replace(/\.apk$/i, "").replace(/[_-]+/g, " ").trim();
        if (autoName) setFormName(autoName);
      }

      toast({
        title: "APK Uploaded",
        description: `${file.name} (${formatFileSize(file.size)}) uploaded and APK link generated.`,
      });
    } catch (err: any) {
      if (err?.name === "AbortError" || err?.message === "Upload cancelled") {
        toast({ title: "Upload Cancelled", description: "APK upload was stopped." });
      } else {
        toast({
          variant: "destructive",
          title: "APK Upload Failed",
          description: err?.message || "Could not upload APK file.",
        });
      }
    } finally {
      setIsUploadingApk(false);
      abortUploadRef.current = null;
    }
  };

  const handleCancelApkUpload = () => {
    abortUploadRef.current?.abort();
  };

  const handleSave = () => {
    if (isUploadingApk) {
      toast({
        variant: "destructive",
        title: "Upload In Progress",
        description: "Please wait for the APK upload to finish.",
      });
      return;
    }

    if (!formName.trim() || !formLink.trim()) {
      toast({
        variant: "destructive",
        title: "Missing Fields",
        description: "Please provide an App Name and upload an APK file or paste an APK Download Link.",
      });
      return;
    }

    const cleanedLogo = normalizeImageUrl(formLogo);
    const cleanedLink = formLink.trim();
    const cleanedVersion = formVersion.trim();
    const cleanedFileName = formFileName.trim();
    const inferredSourceType: "UPLOADED" | "LINK" =
      formSourceType === "UPLOADED" || cleanedLink.includes("/api/apps/apk/")
        ? "UPLOADED"
        : "LINK";

    const payload: Record<string, any> = {
      name: formName.trim(),
      logoUrl: cleanedLogo || "",
      downloadUrl: cleanedLink,
      sourceType: inferredSourceType,
      ...(cleanedVersion ? { versionName: cleanedVersion } : {}),
      ...(cleanedFileName ? { fileName: cleanedFileName } : {}),
      ...(formFileSize > 0 ? { fileSize: formFileSize } : {}),
    };

    if (editingApp) {
      updateDoc(doc(db, "apps", editingApp.id), payload)
        .then(() => toast({ title: "App Updated" }))
        .catch(() => {
          errorEmitter.emit(
            "permission-error",
            new FirestorePermissionError({
              path: `apps/${editingApp.id}`,
              operation: "update",
              requestResourceData: payload,
            })
          );
        });
    } else {
      const createPayload = {
        ...payload,
        createdAt: serverTimestamp(),
      };
      addDoc(collection(db, "apps"), createPayload)
        .then(() => toast({ title: "App Added to Store" }))
        .catch(() => {
          errorEmitter.emit(
            "permission-error",
            new FirestorePermissionError({
              path: "apps",
              operation: "create",
              requestResourceData: createPayload,
            })
          );
        });
    }

    setIsModalOpen(false);
    resetForm();
  };

  const resetForm = () => {
    abortUploadRef.current?.abort();
    setFormName("");
    setFormVersion("");
    setFormLogo("");
    setFormLink("");
    setFormFileName("");
    setFormFileSize(0);
    setFormSourceType("LINK");
    setEditingApp(null);
    setPreviewError(false);
    setIsUploadingLogo(false);
    setIsUploadingApk(false);
    setApkUploadProgress(0);
    setApkUploadedBytes(0);
    setApkTotalBytes(0);
  };

  const openEdit = (app: AppRecord) => {
    setEditingApp(app);
    setFormName(app.name);
    setFormVersion(app.versionName || "");
    setFormLogo(app.logoUrl);
    setFormLink(resolveAppDownloadUrl(app.downloadUrl));
    setFormFileName(app.fileName || "");
    setFormFileSize(app.fileSize || 0);
    setFormSourceType(
      app.sourceType || (app.downloadUrl?.includes("/api/apps/apk/") ? "UPLOADED" : "LINK")
    );
    setPreviewError(false);
    setIsModalOpen(true);
  };

  const cleanupStoredApk = async (downloadUrl?: string) => {
    if (!downloadUrl) return;
    const storedName = extractLocalApkFilename(downloadUrl);
    if (!storedName) return;
    try {
      await fetch(`/api/apps/apk/${encodeURIComponent(storedName)}`, {
        method: "DELETE",
      });
    } catch {
      // best-effort cleanup
    }
  };

  const confirmDelete = () => {
    if (!appToDelete) return;
    const targetApp = appToDelete;
    const docRef = doc(db, "apps", targetApp.id);
    deleteDoc(docRef)
      .then(() => {
        cleanupStoredApk(targetApp.downloadUrl);
        toast({ title: "App Removed" });
        setAppToDelete(null);
      })
      .catch(() => {
        errorEmitter.emit(
          "permission-error",
          new FirestorePermissionError({
            path: docRef.path,
            operation: "delete",
          })
        );
        setAppToDelete(null);
      });
  };

  const handleClearAll = async () => {
    setIsDeletingAll(true);
    setIsConfirmClearOpen(false);
    try {
      const snap = await getDocs(collection(db, "apps"));
      const batch = writeBatch(db);
      const urlsToClean: string[] = [];
      snap.docs.forEach((d) => {
        const data = d.data() as AppRecord;
        if (data.downloadUrl) urlsToClean.push(data.downloadUrl);
        batch.delete(d.ref);
      });
      batch
        .commit()
        .then(() => {
          urlsToClean.forEach((u) => cleanupStoredApk(u));
          toast({
            title: "Store Cleared",
            description: "All previously added apps have been removed.",
          });
          setIsDeletingAll(false);
        })
        .catch(() => {
          errorEmitter.emit(
            "permission-error",
            new FirestorePermissionError({
              path: "apps",
              operation: "delete",
            })
          );
          setIsDeletingAll(false);
        });
    } catch {
      toast({ variant: "destructive", title: "Operation Failed" });
      setIsDeletingAll(false);
    }
  };

  const isSuperAdmin = currentUser?.role === "SUPER_ADMIN";

  if (isAuthLoading || isLoading) {
    return (
      <Shell>
        <div className="flex items-center justify-center h-[60vh]">
          <Loader2 className="animate-spin text-primary" />
        </div>
      </Shell>
    );
  }

  return (
    <Shell>
      <div className="space-y-8 animate-grow">
        <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
          <div className="space-y-1">
            <h2 className="text-sm font-bold uppercase tracking-widest text-muted-foreground">
              Staff Resource Center
            </h2>
            <p className="text-xs text-muted-foreground">
              Upload APKs, copy direct APK download links, and install official Gramin TV apps.
            </p>
          </div>
          {isSuperAdmin && (
            <div className="flex gap-2 w-full md:w-auto">
              <Button
                variant="outline"
                onClick={() => setIsConfirmClearOpen(true)}
                disabled={isDeletingAll || apps.length === 0}
                className="gap-2 border-destructive/20 text-destructive hover:bg-destructive/10"
              >
                {isDeletingAll ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Trash2 className="w-4 h-4" />
                )}
                Clear Store
              </Button>
              <Button
                onClick={() => {
                  resetForm();
                  setIsModalOpen(true);
                }}
                className="gap-2 shadow-lg shadow-primary/20"
              >
                <Plus className="w-4 h-4" /> Add Application / APK
              </Button>
            </div>
          )}
        </div>

        {apps.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-20 border border-dashed rounded-3xl border-border/40 bg-secondary/10">
            <Smartphone className="w-12 h-12 mb-4 text-muted-foreground" />
            <p className="text-sm font-bold uppercase tracking-widest text-foreground">
              No Apps Published Yet
            </p>
            <p className="text-xs text-muted-foreground mt-2">
              {isSuperAdmin
                ? "Click 'Add Application / APK' to upload an APK file or add a download link."
                : "Check back later for staff resources."}
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-6">
            {apps.map((app) => {
              const resolvedUrl = resolveAppDownloadUrl(app.downloadUrl);
              const isUploaded =
                app.sourceType === "UPLOADED" || app.downloadUrl?.includes("/api/apps/apk/");
              const sizeLabel = formatFileSize(app.fileSize);

              return (
                <Card
                  key={app.id}
                  className="border-border/60 bg-card overflow-hidden hover:border-primary/50 transition-all flex flex-col group shadow-lg"
                >
                  <CardHeader className="p-5 flex flex-row items-center gap-3.5 border-b border-border/50 bg-secondary/20">
                    <div className="w-14 h-14 bg-background rounded-2xl border border-border/60 p-2 flex items-center justify-center overflow-hidden flex-shrink-0 group-hover:scale-105 transition-transform">
                      <AppLogoDisplay url={app.logoUrl} name={app.name} />
                    </div>
                    <div className="min-w-0 flex-1">
                      <CardTitle className="text-base font-extrabold truncate text-foreground">
                        {app.name}
                      </CardTitle>
                      <div className="flex flex-wrap items-center gap-1.5 mt-1">
                        {app.versionName && (
                          <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-primary/12 text-primary font-mono">
                            {app.versionName}
                          </span>
                        )}
                        <span
                          className={cn(
                            "text-[10px] font-bold px-2 py-0.5 rounded-md border",
                            isUploaded
                              ? "bg-emerald-500/12 text-emerald-700 dark:text-emerald-400 border-emerald-500/30"
                              : "bg-blue-500/10 text-blue-700 dark:text-blue-400 border-blue-500/25"
                          )}
                        >
                          {isUploaded ? (sizeLabel ? `APK • ${sizeLabel}` : "Uploaded APK") : "APK Link"}
                        </span>
                      </div>
                    </div>
                  </CardHeader>

                  <CardContent className="flex-1 p-5 flex flex-col justify-between gap-4">
                    <div className="flex items-center gap-3">
                      <div className="w-10 h-10 rounded-xl bg-primary/10 border border-primary/20 flex items-center justify-center shrink-0">
                        <FileArchive className="w-5 h-5 text-primary" />
                      </div>
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-foreground truncate">
                          {app.fileName || `${app.name}.apk`}
                        </p>
                        <p className="text-[11px] text-muted-foreground">
                          Ready for Android / Android TV installation
                        </p>
                      </div>
                    </div>

                    <div className="p-2.5 rounded-xl bg-secondary/40 border border-border/60 space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground flex items-center gap-1">
                          <Link2 className="w-3 h-3 text-primary" /> APK Link
                        </span>
                        <button
                          type="button"
                          onClick={() => handleCopyLink(app.downloadUrl, app.id)}
                          className="inline-flex items-center gap-1 text-[11px] font-bold text-primary hover:underline"
                        >
                          {copiedId === app.id ? (
                            <>
                              <Check className="w-3 h-3 text-emerald-500" />
                              <span className="text-emerald-600 dark:text-emerald-400">Copied</span>
                            </>
                          ) : (
                            <>
                              <Copy className="w-3 h-3" />
                              <span>Copy Link</span>
                            </>
                          )}
                        </button>
                      </div>
                      <p
                        className="text-[11px] font-mono text-foreground/80 truncate select-all"
                        title={resolvedUrl}
                      >
                        {resolvedUrl}
                      </p>
                    </div>

                    {missingApkIds[app.id] && (
                      <div className="px-3 py-2 rounded-xl bg-rose-500/10 border border-rose-500/30 flex items-center justify-between gap-2 text-[11px]">
                        <span className="font-bold text-rose-600 dark:text-rose-400 flex items-center gap-1.5">
                          <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                          APK missing — Re-upload needed
                        </span>
                        {isSuperAdmin && (
                          <button
                            type="button"
                            onClick={() => openEdit(app)}
                            className="font-extrabold text-primary hover:underline shrink-0"
                          >
                            Re-upload
                          </button>
                        )}
                      </div>
                    )}
                  </CardContent>

                  <CardFooter className="p-4 bg-secondary/20 border-t border-border/50 gap-2">
                    <Button
                      type="button"
                      onClick={() => handleDownloadApk(app)}
                      className="flex-1 gap-2 h-10 shadow-md shadow-primary/20"
                    >
                      <Download className="w-4 h-4" /> Download APK
                    </Button>
                    {isSuperAdmin && (
                      <div className="flex gap-1">
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-10 w-10"
                          onClick={() => openEdit(app)}
                          title="Edit App"
                        >
                          <Edit2 className="w-4 h-4" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-10 w-10 hover:text-destructive"
                          onClick={() => setAppToDelete(app)}
                          title="Delete App"
                        >
                          <Trash2 className="w-4 h-4" />
                        </Button>
                      </div>
                    )}
                  </CardFooter>
                </Card>
              );
            })}
          </div>
        )}

        <Dialog
          open={isModalOpen}
          onOpenChange={(open) => {
            if (!open) {
              resetForm();
            }
            setIsModalOpen(open);
          }}
        >
          <DialogContent className="sm:max-w-lg max-h-[90vh] overflow-y-auto">
            <DialogHeader>
              <DialogTitle>
                {editingApp ? "Modify Application" : "Upload APK / Add App Link"}
              </DialogTitle>
              <DialogDescription>
                Upload an .apk file directly to generate a download link, or paste an existing APK URL.
              </DialogDescription>
            </DialogHeader>

            <div className="space-y-4 py-3">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="space-y-1.5 sm:col-span-2">
                  <label className="text-xs font-bold uppercase text-muted-foreground">
                    App Name
                  </label>
                  <Input
                    value={formName}
                    onChange={(e) => setFormName(e.target.value)}
                    placeholder="e.g. Gramin TV Player"
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="text-xs font-bold uppercase text-muted-foreground">
                    Version (Opt)
                  </label>
                  <Input
                    value={formVersion}
                    onChange={(e) => setFormVersion(e.target.value)}
                    placeholder="e.g. v2.1"
                  />
                </div>
              </div>

              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-bold uppercase text-muted-foreground flex items-center gap-2">
                    <ImageIcon className="w-3.5 h-3.5 text-primary" /> App Logo
                  </label>
                  {formLogo && (
                    <button
                      type="button"
                      onClick={() => {
                        setFormLogo("");
                        setPreviewError(false);
                      }}
                      className="text-[11px] text-destructive hover:underline font-medium flex items-center gap-1"
                    >
                      <X className="w-3 h-3" /> Remove
                    </button>
                  )}
                </div>

                <div className="flex gap-3 items-center p-3 rounded-2xl bg-secondary/20 border border-border/50">
                  <div className="w-14 h-14 bg-background rounded-xl border border-border/80 p-1.5 flex items-center justify-center overflow-hidden flex-shrink-0 shadow-inner">
                    {formLogo ? (
                      !previewError ? (
                        <img
                          src={normalizeImageUrl(formLogo)}
                          alt="Preview"
                          referrerPolicy="no-referrer"
                          onError={() => setPreviewError(true)}
                          onLoad={() => setPreviewError(false)}
                          className="max-w-full max-h-full object-contain"
                        />
                      ) : (
                        <div className="flex flex-col items-center justify-center text-center text-destructive p-1">
                          <AlertCircle className="w-4 h-4" />
                          <span className="text-[9px] font-bold">Failed</span>
                        </div>
                      )
                    ) : (
                      <Smartphone className="w-6 h-6 text-muted-foreground/40" />
                    )}
                  </div>

                  <div className="flex-1 space-y-2">
                    <label className="inline-block w-full">
                      <input
                        type="file"
                        accept="image/png,image/jpeg,image/webp,image/svg+xml"
                        onChange={handleLogoUpload}
                        className="hidden"
                        disabled={isUploadingLogo}
                      />
                      <span className="inline-flex w-full items-center justify-center px-3 py-1.5 text-xs font-semibold rounded-lg bg-secondary/60 hover:bg-secondary border border-border/60 hover:border-primary/40 cursor-pointer transition-colors gap-2 text-foreground">
                        {isUploadingLogo ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Upload className="w-3.5 h-3.5 text-primary" />
                        )}
                        Upload Image from Device
                      </span>
                    </label>

                    <div className="relative">
                      <Globe className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-muted-foreground" />
                      <Input
                        value={
                          formLogo.startsWith("data:")
                            ? "✓ Image uploaded from device"
                            : formLogo
                        }
                        onChange={(e) => {
                          setFormLogo(e.target.value);
                          setPreviewError(false);
                        }}
                        placeholder="Or paste image URL (https://...)"
                        className="pl-8 text-xs h-8 bg-background"
                        readOnly={formLogo.startsWith("data:")}
                      />
                    </div>
                  </div>
                </div>

                {previewError && (
                  <p className="text-[11px] text-destructive flex items-center gap-1.5">
                    <AlertCircle className="w-3 h-3 flex-shrink-0" />
                    Image link could not be loaded. Please check the URL or upload directly.
                  </p>
                )}
              </div>

              <div className="space-y-2.5">
                <label className="text-xs font-bold uppercase text-muted-foreground flex items-center gap-2">
                  <FileArchive className="w-3.5 h-3.5 text-primary" /> Upload APK File (.apk)
                </label>

                <div className="p-3.5 rounded-2xl border-2 border-dashed border-primary/35 bg-primary/5 space-y-3">
                  <label className="block">
                    <input
                      type="file"
                      accept=".apk,application/vnd.android.package-archive"
                      onChange={handleApkUpload}
                      className="hidden"
                      disabled={isUploadingApk}
                    />
                    <span
                      className={cn(
                        "flex flex-col items-center justify-center gap-1.5 py-3 px-4 rounded-xl border border-border/60 bg-background hover:bg-secondary/60 cursor-pointer transition-colors text-center",
                        isUploadingApk && "opacity-60 pointer-events-none"
                      )}
                    >
                      {isUploadingApk ? (
                        <Loader2 className="w-5 h-5 text-primary animate-spin" />
                      ) : (
                        <Upload className="w-5 h-5 text-primary" />
                      )}
                      <span className="text-xs font-bold text-foreground">
                        {isUploadingApk
                          ? "Uploading APK..."
                          : "Choose .apk file from device"}
                      </span>
                      <span className="text-[11px] text-muted-foreground">
                        Auto-generates a direct APK download link after upload (up to 200 MB)
                      </span>
                    </span>
                  </label>

                  {isUploadingApk && (
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between text-[11px] font-semibold">
                        <span className="text-primary">
                          Uploading... {apkUploadProgress}%
                        </span>
                        <span className="text-muted-foreground font-mono">
                          {formatFileSize(apkUploadedBytes)} / {formatFileSize(apkTotalBytes)}
                        </span>
                      </div>
                      <div className="w-full h-2 rounded-full bg-secondary overflow-hidden">
                        <div
                          className="h-full bg-primary transition-all duration-200"
                          style={{ width: `${apkUploadProgress}%` }}
                        />
                      </div>
                      <div className="flex justify-end">
                        <button
                          type="button"
                          onClick={handleCancelApkUpload}
                          className="text-[11px] font-bold text-destructive hover:underline"
                        >
                          Cancel Upload
                        </button>
                      </div>
                    </div>
                  )}

                  {!isUploadingApk && formFileName && formSourceType === "UPLOADED" && (
                    <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-emerald-500/12 border border-emerald-500/30 text-xs">
                      <div className="flex items-center gap-2 min-w-0">
                        <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                        <span className="font-bold text-foreground truncate">
                          {formFileName}
                        </span>
                        {formFileSize > 0 && (
                          <span className="text-[11px] text-muted-foreground font-mono shrink-0">
                            ({formatFileSize(formFileSize)})
                          </span>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setFormFileName("");
                          setFormFileSize(0);
                          setFormSourceType("LINK");
                          setFormLink("");
                        }}
                        className="text-muted-foreground hover:text-destructive shrink-0"
                        title="Remove uploaded APK"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  )}
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-bold uppercase text-muted-foreground flex items-center gap-2">
                  <Link2 className="w-3.5 h-3.5 text-primary" /> APK Download Link
                </label>
                <div className="flex gap-2">
                  <Input
                    value={formLink}
                    onChange={(e) => {
                      const val = e.target.value;
                      setFormLink(val);
                      if (!val.includes("/api/apps/apk/")) {
                        setFormSourceType("LINK");
                      }
                    }}
                    placeholder="https://... (auto-filled after APK upload)"
                    className="font-mono text-xs"
                  />
                  <Button
                    type="button"
                    variant="outline"
                    size="icon"
                    disabled={!formLink.trim()}
                    onClick={() => handleCopyLink(formLink, "modal-link")}
                    title="Copy APK Link"
                  >
                    {copiedId === "modal-link" ? (
                      <Check className="w-4 h-4 text-emerald-500" />
                    ) : (
                      <Copy className="w-4 h-4" />
                    )}
                  </Button>
                </div>
                <p className="text-[11px] text-muted-foreground">
                  APK upload hone ke baad link automatic generate ho jayega, ya aap apna external APK link bhi daal sakte hain.
                </p>
              </div>
            </div>

            <DialogFooter>
              <Button
                onClick={handleSave}
                disabled={isUploadingApk}
                className="w-full h-11 font-bold"
              >
                {isUploadingApk ? (
                  <>
                    <Loader2 className="w-4 h-4 mr-2 animate-spin" /> Uploading APK...
                  </>
                ) : editingApp ? (
                  "Save Changes"
                ) : (
                  "Confirm Publication"
                )}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        <AlertDialog
          open={!!appToDelete}
          onOpenChange={(open) => !open && setAppToDelete(null)}
        >
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Remove Application?</AlertDialogTitle>
              <AlertDialogDescription>
                This will permanently delete the app from the store. Staff members will no longer be able to download it.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Cancel</AlertDialogCancel>
              <AlertDialogAction
                onClick={confirmDelete}
                className="bg-destructive hover:bg-destructive/90"
              >
                Remove App
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>

        <AlertDialog open={isConfirmClearOpen} onOpenChange={setIsConfirmClearOpen}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle className="text-destructive">
                Clear Entire Store?
              </AlertDialogTitle>
              <AlertDialogDescription>
                CRITICAL ACTION: This will permanently delete ALL applications currently published in the store. This action is irreversible.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Cancel</AlertDialogCancel>
              <AlertDialogAction
                onClick={handleClearAll}
                className="bg-destructive hover:bg-destructive/90"
              >
                Delete All Apps
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </div>
    </Shell>
  );
}
