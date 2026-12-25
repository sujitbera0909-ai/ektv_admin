
"use client";

import { useEffect, useState } from "react";
import { Shell } from "@/components/layout/Shell";
import { 
  Plus, Search, Tv, Trash2, Edit2, Image as ImageIcon,
  GripVertical, RefreshCw, Loader2, CheckSquare, Square,
  X, Trash, ArrowRight, FileText, Upload, Copy, Download,
  Check, Stamp, Database
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent } from "@/components/ui/card";
import { 
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter
} from "@/components/ui/dialog";
import { 
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue 
} from "@/components/ui/select";
import { Checkbox } from "@/components/ui/checkbox";
import { Switch } from "@/components/ui/switch";
import { db, auth } from "@/lib/firebase";
import { signInAnonymously } from "firebase/auth";
import { 
  collection, onSnapshot, addDoc, deleteDoc, doc, updateDoc, setDoc,
  serverTimestamp, writeBatch, query, orderBy
} from "firebase/firestore";
import { Channel, Category, ChannelSource } from "@/types";
import { useToast } from "@/hooks/use-toast";
import { useAuth } from "@/hooks/use-auth";
import { errorEmitter } from "@/firebase/error-emitter";
import { FirestorePermissionError } from "@/firebase/errors";
import { cn } from "@/lib/utils";
import { normalizeImageUrl, processImageFile } from "@/lib/image-utils";

function isTsChannel(channel: Channel): boolean {
  return (channel.sources || []).some((src) => {
    const url = (src?.url || "").toLowerCase();
    const mime = (src?.mimeType || "").toLowerCase();
    return src?.type === "ts" || mime.includes("mp2t") || /\.ts(\?|$|\|)/.test(url);
  });
}

function getStreamBadge(channel: Channel): "TS" | "DASH" | "HLS" {
  if (isTsChannel(channel)) return "TS";
  const isDash = (channel.sources || []).some((src) => {
    const url = (src?.url || "").toLowerCase();
    const mime = (src?.mimeType || "").toLowerCase();
    return src?.type === "dash" || mime.includes("dash") || url.includes(".mpd");
  });
  return isDash ? "DASH" : "HLS";
}

function ChannelLogoDisplay({ url, name }: { url?: string; name: string }) {
  const [error, setError] = useState(false);
  const normalized = normalizeImageUrl(url);

  useEffect(() => {
    setError(false);
  }, [url]);

  if (!normalized || error) {
    return <Tv className="w-12 h-12 text-muted-foreground/20" />;
  }

  return (
    <img 
      src={normalized} 
      alt={name} 
      referrerPolicy="no-referrer"
      onError={() => setError(true)}
      className="object-cover w-full h-full group-hover:scale-110 transition-transform duration-500" 
    />
  );
}

export default function ChannelsPage() {
  const { user: currentUser, isLoading: isAuthLoading } = useAuth();
  const [channels, setChannels] = useState<Channel[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [search, setSearch] = useState("");
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingChannel, setEditingChannel] = useState<Channel | null>(null);
  const [draggedChannelId, setDraggedChannelId] = useState<string | null>(null);
  const [isFixingSequence, setIsFixingSequence] = useState(false);

  // Bulk Selection State
  const [isSelectMode, setIsSelectMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [isDeletingBulk, setIsDeletingBulk] = useState(false);
  
  // Range Delete State
  const [rangeFrom, setRangeFrom] = useState<number | "">("");
  const [rangeTo, setRangeTo] = useState<number | "">("");

  // Filter & Watermark state
  const [streamFilter, setStreamFilter] = useState<"ALL" | "TS" | "WM_ON" | "WM_OFF">("ALL");
  const [togglingWatermarkIds, setTogglingWatermarkIds] = useState<Record<string, boolean>>({});
  const [togglingSourceWmKeys, setTogglingSourceWmKeys] = useState<Record<string, boolean>>({});
  const [isBulkUpdatingWatermark, setIsBulkUpdatingWatermark] = useState(false);
  const [globalWatermarkEnabled, setGlobalWatermarkEnabled] = useState(false);
  const [globalWatermarkExists, setGlobalWatermarkExists] = useState(false);
  const [isUpdatingGlobalWatermark, setIsUpdatingGlobalWatermark] = useState(false);
  const [isSyncingWatermarkFields, setIsSyncingWatermarkFields] = useState(false);

  // Form state
  const [name, setName] = useState("");
  const [logoUrl, setLogoUrl] = useState("");
  const [epgUrl, setEpgUrl] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [channelNumber, setChannelNumber] = useState<number | "">("");
  const [description, setDescription] = useState("");
  const [player, setPlayer] = useState<'shaka' | 'vlc' | 'expo'>('shaka');
  const [watermarkEnabled, setWatermarkEnabled] = useState(false);
  const [sources, setSources] = useState<ChannelSource[]>([{ name: "Server 1", url: "", type: "hls", mimeType: "application/x-mpegURL", watermarkEnabled: false }]);
  const [isUploadingLogo, setIsUploadingLogo] = useState(false);
  const [isM3uModalOpen, setIsM3uModalOpen] = useState(false);
  const [isCopiedM3u, setIsCopiedM3u] = useState(false);
  const [isSaving, setIsSaving] = useState(false);

  const { toast } = useToast();

  const handleLogoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      setIsUploadingLogo(true);
      const dataUrl = await processImageFile(file);
      setLogoUrl(dataUrl);
      toast({ title: "Logo Attached", description: "Channel logo processed." });
    } catch (err: any) {
      toast({ variant: "destructive", title: "Upload Failed", description: err.message || "Failed to process logo" });
    } finally {
      setIsUploadingLogo(false);
      e.target.value = '';
    }
  };

  useEffect(() => {
    if (isAuthLoading || currentUser?.role !== 'SUPER_ADMIN') return;

    const unsub = onSnapshot(
      query(collection(db, "channels"), orderBy("channelNumber", "asc")), 
      (snap) => {
        setChannels(snap.docs.map(doc => ({ id: doc.id, ...doc.data() } as Channel)));
      },
      (error) => {
        errorEmitter.emit('permission-error', new FirestorePermissionError({
          path: 'channels',
          operation: 'list'
        }));
      }
    );
    const unsubCat = onSnapshot(
      collection(db, "categories"), 
      (snap) => {
        setCategories(snap.docs.map(doc => ({ id: doc.id, ...doc.data() } as Category)));
      },
      (error) => {
        errorEmitter.emit('permission-error', new FirestorePermissionError({
          path: 'categories',
          operation: 'list'
        }));
      }
    );
    const unsubGlobalWm = onSnapshot(
      doc(db, "settings", "watermark"),
      (snap) => {
        if (snap.exists()) {
          const data = snap.data();
          setGlobalWatermarkEnabled(Boolean(data?.enabled));
          setGlobalWatermarkExists(true);
        } else {
          setGlobalWatermarkEnabled(false);
          setGlobalWatermarkExists(false);
        }
      },
      () => {
        errorEmitter.emit('permission-error', new FirestorePermissionError({
          path: 'settings/watermark',
          operation: 'get'
        }));
      }
    );
    return () => { unsub(); unsubCat(); unsubGlobalWm(); };
  }, [currentUser, isAuthLoading]);

  // PROTECTION: STRICT SUPER ADMIN CHECK
  if (isAuthLoading) {
    return <Shell><div className="flex items-center justify-center h-[60vh]"><Loader2 className="animate-spin text-primary" /></div></Shell>;
  }

  if (currentUser?.role !== 'SUPER_ADMIN') {
    return (
      <Shell>
        <div className="flex flex-col items-center justify-center h-[60vh] space-y-4">
          <div className="p-4 bg-destructive/10 rounded-full">
            <X className="w-12 h-12 text-destructive" />
          </div>
          <div className="text-center">
            <h2 className="text-xl font-bold uppercase tracking-widest text-destructive">Access Denied</h2>
            <p className="text-muted-foreground text-sm">Super Admin privileges are required to manage channels.</p>
          </div>
        </div>
      </Shell>
    );
  }

  const resequenceAll = async (currentChannels: Channel[] = channels) => {
    if (currentChannels.length === 0) return;
    setIsFixingSequence(true);
    
    const sorted = [...currentChannels].sort((a, b) => (a.channelNumber || 0) - (b.channelNumber || 0));
    const batch = writeBatch(db);
    
    let changed = false;
    sorted.forEach((ch, index) => {
      const newNum = index + 1;
      if (ch.channelNumber !== newNum) {
        batch.update(doc(db, "channels", ch.id), { channelNumber: newNum });
        changed = true;
      }
    });

    if (changed) {
      try {
        await batch.commit();
        toast({ title: "Sequence Compacted", description: "All gaps in channel numbering have been fixed." });
      } catch (err) {
        toast({ variant: "destructive", title: "Sequence Error", description: "Could not update channel numbers." });
      }
    } else {
      toast({ title: "Sequence Valid", description: "Channel numbering is already perfect." });
    }
    setIsFixingSequence(false);
  };

  const handleSave = async () => {
    if (!name.trim()) {
      toast({
        variant: "destructive",
        title: "Channel Name Required",
        description: "Please enter a name for the channel or stream."
      });
      return;
    }

    setIsSaving(true);
    let data: any = null;
    try {
      // Ensure user is authenticated to pass Firestore security rules
      if (!auth.currentUser) {
        try {
          await signInAnonymously(auth);
        } catch (authErr) {
          console.warn("Auto-authentication check failed:", authErr);
        }
      }

      const categoryName = categories.find(c => c.id === categoryId)?.name || "General";
      const targetNum = Number(channelNumber) || (channels.length + 1);
      const cleanedLogo = normalizeImageUrl(logoUrl) || "";
      
      const cleanedSources: ChannelSource[] = sources.map((src, idx) => {
        const urlClean = (src.url || "").trim();
        const isDash = src.type === 'dash' || urlClean.toLowerCase().includes('.mpd');
        const isTs = src.type === 'ts' || src.mimeType === 'video/mp2t' || /\.ts(\?|$|\|)/i.test(urlClean);
        const defaultMime = isDash ? 'application/dash+xml' : (isTs ? 'video/mp2t' : 'application/x-mpegURL');
        const finalMime = src.mimeType || defaultMime;
        
        const finalHeaders: Record<string, string> = {};
        if (src.headers) {
          Object.entries(src.headers).forEach(([k, v]) => {
            if (k && v && typeof v === 'string' && v.trim()) {
              finalHeaders[k.trim()] = v.trim();
            }
          });
        }
        if (src.referrer && src.referrer.trim()) {
          finalHeaders.Referer = src.referrer.trim();
        }

        const s: ChannelSource = {
          name: (src.name || "").trim() || `Server ${idx + 1}`,
          url: urlClean,
          type: isDash ? 'dash' : (isTs ? 'ts' : (src.type || 'hls')),
          mimeType: finalMime,
          watermarkEnabled: Boolean(src.watermarkEnabled)
        };

        if (src.userAgent && src.userAgent.trim()) {
          s.userAgent = src.userAgent.trim();
          finalHeaders['User-Agent'] = src.userAgent.trim();
        }
        if (src.referrer && src.referrer.trim()) {
          s.referrer = src.referrer.trim();
        }
        if (Object.keys(finalHeaders).length > 0) {
          s.headers = finalHeaders;
        }

        if (src.drm) {
          const drmObj: any = {
            licenseType: src.drm.licenseType || (src.drm.kid && src.drm.key ? 'clearkey' : 'widevine')
          };
          if (src.drm.kid && src.drm.kid.trim()) drmObj.kid = src.drm.kid.trim();
          if (src.drm.key && src.drm.key.trim()) drmObj.key = src.drm.key.trim();
          if (src.drm.licenseUrl && src.drm.licenseUrl.trim()) drmObj.licenseUrl = src.drm.licenseUrl.trim();
          s.drm = drmObj;
        }

        return s;
      });

      data = { 
        name: name.trim(), 
        logoUrl: cleanedLogo, 
        img: cleanedLogo, 
        epgUrl: epgUrl ? epgUrl.trim() : "",
        categoryId: categoryId || (categories[0]?.id || ""), 
        category: categoryName,
        channelNumber: targetNum,
        number: targetNum,
        description: description ? description.trim() : "", 
        player: player || 'shaka',
        watermarkEnabled: Boolean(watermarkEnabled),
        sources: cleanedSources 
      };

      const batch = writeBatch(db);
      const sorted = [...channels].sort((a, b) => (a.channelNumber || 0) - (b.channelNumber || 0));

      if (editingChannel) {
        const oldNum = editingChannel.channelNumber || editingChannel.number || 0;
        if (oldNum !== targetNum) {
          if (oldNum > targetNum) {
            const affected = sorted.filter(c => (c.channelNumber || 0) >= targetNum && (c.channelNumber || 0) < oldNum);
            affected.forEach(ch => {
              batch.update(doc(db, "channels", ch.id), { channelNumber: (ch.channelNumber || 0) + 1 });
            });
          } else {
            const affected = sorted.filter(c => (c.channelNumber || 0) > oldNum && (c.channelNumber || 0) <= targetNum);
            affected.forEach(ch => {
              batch.update(doc(db, "channels", ch.id), { channelNumber: (ch.channelNumber || 0) - 1 });
            });
          }
        }
        batch.update(doc(db, "channels", editingChannel.id), data);
      } else {
        const conflicting = channels.filter(c => (c.channelNumber || 0) >= targetNum);
        conflicting.forEach(ch => {
          batch.update(doc(db, "channels", ch.id), { channelNumber: (ch.channelNumber || 0) + 1 });
        });
        const newDoc = doc(collection(db, "channels"));
        batch.set(newDoc, data);
      }

      await batch.commit();
      toast({ 
        title: editingChannel ? "Stream Updated" : "Stream Created",
        description: `Successfully saved ${data.name}.`
      });
      setIsModalOpen(false);
      resetForm();
      setTimeout(() => resequenceAll(), 800);
    } catch (err: any) {
      console.error("Save error:", err);
      toast({ 
        variant: "destructive", 
        title: "Save Failed", 
        description: err.message || "Failed to write stream to database." 
      });
      errorEmitter.emit('permission-error', new FirestorePermissionError({
        path: 'channels',
        operation: editingChannel ? 'update' : 'create',
        requestResourceData: data
      }));
    } finally {
      setIsSaving(false);
    }
  };

  const handleDelete = async (id: string) => {
    try {
      await deleteDoc(doc(db, "channels", id));
      toast({ title: "Channel Removed" });
      const remaining = channels.filter(c => c.id !== id);
      setTimeout(() => resequenceAll(remaining), 500);
    } catch (err) {
      errorEmitter.emit('permission-error', new FirestorePermissionError({
        path: `channels/${id}`,
        operation: 'delete'
      }));
    }
  };

  const handleBulkDelete = async () => {
    if (selectedIds.length === 0) return;
    setIsDeletingBulk(true);
    const batch = writeBatch(db);
    selectedIds.forEach(id => {
      batch.delete(doc(db, "channels", id));
    });

    try {
      await batch.commit();
      toast({ title: "Bulk Delete Successful", description: `${selectedIds.length} channels removed.` });
      const remaining = channels.filter(c => !selectedIds.includes(c.id));
      setIsSelectMode(false);
      setSelectedIds([]);
      setTimeout(() => resequenceAll(remaining), 500);
    } catch (err) {
      toast({ title: "Bulk Delete Failed", variant: "destructive" });
    } finally {
      setIsDeletingBulk(false);
    }
  };

  const handleRangeDelete = async () => {
    if (rangeFrom === "" || rangeTo === "") {
      toast({ title: "Validation Error", description: "Please enter both start and end numbers.", variant: "destructive" });
      return;
    }
    
    const from = Number(rangeFrom);
    const to = Number(rangeTo);
    
    if (from > to) {
      toast({ title: "Validation Error", description: "Start number cannot be greater than end number.", variant: "destructive" });
      return;
    }

    const targets = channels.filter(c => (c.channelNumber || 0) >= from && (c.channelNumber || 0) <= to);
    if (targets.length === 0) {
      toast({ title: "No Channels Found", description: "No channels exist in this range." });
      return;
    }

    setIsDeletingBulk(true);
    const batch = writeBatch(db);
    targets.forEach(c => batch.delete(doc(db, "channels", c.id)));

    try {
      await batch.commit();
      toast({ title: "Range Deleted", description: `Removed ${targets.length} channels.` });
      const remaining = channels.filter(c => !targets.some(t => t.id === c.id));
      setRangeFrom("");
      setRangeTo("");
      setTimeout(() => resequenceAll(remaining), 500);
    } catch (err) {
      toast({ title: "Range Delete Failed", variant: "destructive" });
    } finally {
      setIsDeletingBulk(false);
    }
  };

  const handleToggleWatermark = async (channel: Channel, nextEnabled: boolean) => {
    setTogglingWatermarkIds((prev) => ({ ...prev, [channel.id]: true }));
    try {
      await updateDoc(doc(db, "channels", channel.id), {
        watermarkEnabled: nextEnabled,
      });
      toast({
        title: nextEnabled ? "Watermark ON" : "Watermark OFF",
        description: `${channel.name} watermark ${nextEnabled ? "enabled" : "disabled"}.`,
      });
    } catch {
      errorEmitter.emit(
        "permission-error",
        new FirestorePermissionError({
          path: `channels/${channel.id}`,
          operation: "update",
          requestResourceData: { watermarkEnabled: nextEnabled },
        })
      );
      toast({
        variant: "destructive",
        title: "Update Failed",
        description: `Could not update watermark for ${channel.name}.`,
      });
    } finally {
      setTogglingWatermarkIds((prev) => {
        const copy = { ...prev };
        delete copy[channel.id];
        return copy;
      });
    }
  };

  const handleToggleSourceWatermark = async (
    channel: Channel,
    sourceIdx: number,
    nextEnabled: boolean
  ) => {
    const key = `${channel.id}:${sourceIdx}`;
    setTogglingSourceWmKeys((prev) => ({ ...prev, [key]: true }));
    const updatedSources = (channel.sources || []).map((s, idx) =>
      idx === sourceIdx ? { ...s, watermarkEnabled: nextEnabled } : s
    );
    try {
      await updateDoc(doc(db, "channels", channel.id), {
        sources: updatedSources,
      });
      const sourceLabel = channel.sources?.[sourceIdx]?.name || `Server ${sourceIdx + 1}`;
      toast({
        title: nextEnabled ? "Source Watermark ON" : "Source Watermark OFF",
        description: `${channel.name} · ${sourceLabel} watermark ${nextEnabled ? "enabled" : "disabled"}.`,
      });
    } catch {
      errorEmitter.emit(
        "permission-error",
        new FirestorePermissionError({
          path: `channels/${channel.id}`,
          operation: "update",
          requestResourceData: { sources: updatedSources },
        })
      );
      toast({
        variant: "destructive",
        title: "Update Failed",
        description: `Could not update watermark for source ${sourceIdx + 1}.`,
      });
    } finally {
      setTogglingSourceWmKeys((prev) => {
        const copy = { ...prev };
        delete copy[key];
        return copy;
      });
    }
  };

  const handleBulkWatermark = async (targets: Channel[], nextEnabled: boolean) => {
    if (targets.length === 0) return;
    setIsBulkUpdatingWatermark(true);
    try {
      const chunkSize = 400;
      for (let i = 0; i < targets.length; i += chunkSize) {
        const batch = writeBatch(db);
        targets.slice(i, i + chunkSize).forEach((ch) => {
          batch.update(doc(db, "channels", ch.id), { watermarkEnabled: nextEnabled });
        });
        await batch.commit();
      }
      toast({
        title: nextEnabled ? "Watermark Turned ON" : "Watermark Turned OFF",
        description: `Updated ${targets.length} channel(s).`,
      });
      if (isSelectMode) {
        setIsSelectMode(false);
        setSelectedIds([]);
      }
    } catch {
      toast({
        variant: "destructive",
        title: "Bulk Update Failed",
        description: "Could not update watermark setting.",
      });
    } finally {
      setIsBulkUpdatingWatermark(false);
    }
  };

  const handleToggleGlobalWatermark = async (nextEnabled: boolean) => {
    setIsUpdatingGlobalWatermark(true);
    try {
      await setDoc(
        doc(db, "settings", "watermark"),
        { enabled: nextEnabled, updatedAt: serverTimestamp() },
        { merge: true }
      );
      toast({
        title: nextEnabled ? "Firebase Watermark ON" : "Firebase Watermark OFF",
        description: `Global setting saved to settings/watermark (${nextEnabled ? "enabled" : "disabled"}).`,
      });
    } catch {
      errorEmitter.emit(
        "permission-error",
        new FirestorePermissionError({
          path: "settings/watermark",
          operation: "write",
          requestResourceData: { enabled: nextEnabled },
        })
      );
      toast({
        variant: "destructive",
        title: "Firebase Update Failed",
        description: "Could not save global watermark setting to Firestore.",
      });
    } finally {
      setIsUpdatingGlobalWatermark(false);
    }
  };

  const handleSyncMissingWatermarkToFirebase = async () => {
    const missing = channels.filter(
      (c) =>
        typeof c.watermarkEnabled !== "boolean" ||
        (c.sources || []).some((s) => typeof s.watermarkEnabled !== "boolean")
    );
    if (missing.length === 0 && globalWatermarkExists) {
      toast({ title: "Already Synced", description: "All channels and sources already have watermarkEnabled in Firebase." });
      return;
    }
    setIsSyncingWatermarkFields(true);
    try {
      if (!globalWatermarkExists) {
        await setDoc(
          doc(db, "settings", "watermark"),
          { enabled: globalWatermarkEnabled, updatedAt: serverTimestamp() },
          { merge: true }
        );
      }
      const chunkSize = 400;
      for (let i = 0; i < missing.length; i += chunkSize) {
        const batch = writeBatch(db);
        missing.slice(i, i + chunkSize).forEach((ch) => {
          const channelWm = typeof ch.watermarkEnabled === "boolean" ? ch.watermarkEnabled : false;
          const syncedSources = (ch.sources || []).map((s) => ({
            ...s,
            watermarkEnabled: typeof s.watermarkEnabled === "boolean" ? s.watermarkEnabled : channelWm,
          }));
          batch.update(doc(db, "channels", ch.id), {
            watermarkEnabled: channelWm,
            ...(syncedSources.length > 0 ? { sources: syncedSources } : {}),
          });
        });
        await batch.commit();
      }
      toast({
        title: "Synced to Firebase",
        description: missing.length > 0
          ? `Added watermarkEnabled field to ${missing.length} channel(s) and their sources.`
          : "Created settings/watermark in Firebase.",
      });
    } catch {
      toast({
        variant: "destructive",
        title: "Sync Failed",
        description: "Could not sync watermark fields to Firebase.",
      });
    } finally {
      setIsSyncingWatermarkFields(false);
    }
  };

  const toggleSelection = (id: string) => {
    setSelectedIds(prev => prev.includes(id) ? prev.filter(i => i !== id) : [...prev, id]);
  };

  const selectAll = () => {
    const currentResults = sortedChannelsList;
    if (selectedIds.length === currentResults.length) {
      setSelectedIds([]);
    } else {
      setSelectedIds(currentResults.map(c => c.id));
    }
  };

  const resetForm = () => {
    const maxNumber = channels.reduce((max, ch) => Math.max(max, ch.channelNumber || ch.number || 0), 0);
    setName("");
    setLogoUrl("");
    setEpgUrl("");
    setCategoryId("");
    setChannelNumber(maxNumber + 1);
    setDescription("");
    setPlayer('shaka');
    setWatermarkEnabled(false);
    setSources([{ name: "Server 1", url: "", type: "hls", mimeType: "application/x-mpegURL", watermarkEnabled: false }]);
    setEditingChannel(null);
  };

  const editChannel = (ch: Channel) => {
    setEditingChannel(ch);
    setName(ch.name || "");
    setLogoUrl(ch.logoUrl || ch.img || "");
    setEpgUrl(ch.epgUrl || "");
    setCategoryId(ch.categoryId || (categories[0]?.id || ""));
    setChannelNumber(ch.channelNumber || ch.number || "");
    setDescription(ch.description || "");
    setPlayer(ch.player || 'shaka');
    setWatermarkEnabled(Boolean(ch.watermarkEnabled));
    setSources(
      ch.sources && ch.sources.length > 0
        ? ch.sources.map((s, idx) => {
            const urlStr = s.url || "";
            const isDash = s.type === 'dash' || urlStr.toLowerCase().includes('.mpd');
            const isTs = s.type === 'ts' || s.mimeType === 'video/mp2t' || /\.ts(\?|$|\|)/i.test(urlStr);
            return {
              name: s.name || `Server ${idx + 1}`,
              url: urlStr,
              type: isDash ? 'dash' : (isTs ? 'ts' : (s.type || 'hls')),
              mimeType: s.mimeType || (isDash ? 'application/dash+xml' : (isTs ? 'video/mp2t' : 'application/x-mpegURL')),
              watermarkEnabled: typeof s.watermarkEnabled === "boolean" ? s.watermarkEnabled : Boolean(ch.watermarkEnabled),
              userAgent: s.userAgent || s.headers?.['User-Agent'] || "",
              referrer: s.referrer || s.headers?.Referer || "",
              headers: s.headers ? { ...s.headers } : {},
              ...(s.drm ? {
                drm: {
                  licenseType: s.drm.licenseType || (s.drm.kid && s.drm.key ? 'clearkey' : 'widevine'),
                  licenseUrl: s.drm.licenseUrl || "",
                  kid: s.drm.kid || "",
                  key: s.drm.key || ""
                }
              } : {})
            };
          })
        : [{ name: "Server 1", url: "", type: "hls", mimeType: "application/x-mpegURL", watermarkEnabled: Boolean(ch.watermarkEnabled) }]
    );
    setIsModalOpen(true);
  };

  // Drag and Drop Logic
  const handleDragStart = (e: React.DragEvent, id: string) => {
    if (isSelectMode) return;
    setDraggedChannelId(id);
    e.dataTransfer.setData("channelId", id);
    e.dataTransfer.effectAllowed = "move";
  };

  const handleDragOver = (e: React.DragEvent) => {
    if (isSelectMode) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = "move";
  };

  const handleDrop = async (e: React.DragEvent, targetId: string) => {
    if (isSelectMode) return;
    e.preventDefault();
    const sourceId = e.dataTransfer.getData("channelId");
    if (!sourceId || sourceId === targetId) return;

    const sourceChannel = channels.find(c => c.id === sourceId);
    const targetChannel = channels.find(c => c.id === targetId);
    if (!sourceChannel || !targetChannel) return;

    const sourceNum = sourceChannel.channelNumber || 0;
    const targetNum = targetChannel.channelNumber || 0;

    const sortedChannels = [...channels].sort((a, b) => (a.channelNumber || 0) - (b.channelNumber || 0));
    const batch = writeBatch(db);
    
    if (sourceNum === targetNum) return;

    if (sourceNum > targetNum) {
      const affected = sortedChannels.filter(c => (c.channelNumber || 0) >= targetNum && (c.channelNumber || 0) < sourceNum);
      affected.forEach(ch => {
        batch.update(doc(db, "channels", ch.id), { channelNumber: (ch.channelNumber || 0) + 1 });
      });
      batch.update(doc(db, "channels", sourceId), { channelNumber: targetNum });
    } else {
      const affected = sortedChannels.filter(c => (c.channelNumber || 0) > sourceNum && (c.channelNumber || 0) <= targetNum);
      affected.forEach(ch => {
        batch.update(doc(db, "channels", ch.id), { channelNumber: (ch.channelNumber || 0) - 1 });
      });
      batch.update(doc(db, "channels", sourceId), { channelNumber: targetNum });
    }

    try {
      await batch.commit();
      toast({ title: "Order Updated" });
      setTimeout(() => resequenceAll(), 800);
    } catch (err) {
      toast({ title: "Reorder Failed", variant: "destructive" });
    }
  };

  const tsChannelsCount = channels.filter(isTsChannel).length;
  const wmOnCount = channels.filter((c) => Boolean(c.watermarkEnabled)).length;
  const wmOffCount = channels.length - wmOnCount;
  const missingWmFieldCount = channels.filter(
    (c) =>
      typeof c.watermarkEnabled !== "boolean" ||
      (c.sources || []).some((s) => typeof s.watermarkEnabled !== "boolean")
  ).length;

  const sortedChannelsList = [...channels]
    .filter((c) => c.name.toLowerCase().includes(search.toLowerCase()))
    .filter((c) => {
      if (streamFilter === "TS") return isTsChannel(c);
      if (streamFilter === "WM_ON") return Boolean(c.watermarkEnabled);
      if (streamFilter === "WM_OFF") return !c.watermarkEnabled;
      return true;
    })
    .sort((a, b) => (a.channelNumber || 0) - (b.channelNumber || 0));

  const addSource = () => {
    setSources(prev => [
      ...prev,
      { name: `Server ${prev.length + 1}`, url: "", type: "hls", mimeType: "application/x-mpegURL", watermarkEnabled: false }
    ]);
  };

  const removeSource = (idx: number) => {
    if (sources.length <= 1) {
      toast({ title: "At least one stream server is required." });
      return;
    }
    setSources(prev => prev.filter((_, i) => i !== idx));
  };
  
  const updateSource = (idx: number, patch: Partial<ChannelSource>) => {
    setSources(prev => {
      const next = [...prev];
      if (!next[idx]) return prev;
      next[idx] = {
        ...next[idx],
        ...patch,
        ...(patch.drm ? { drm: { ...(next[idx].drm || {}), ...patch.drm } } : {}),
        ...(patch.headers ? { headers: { ...(next[idx].headers || {}), ...patch.headers } } : {})
      };
      return next;
    });
  };

  const handleStreamUrlChange = (idx: number, rawUrl: string) => {
    const urlStr = rawUrl || "";

    // Tareeqa 3: Pipe Separator (|) Shortcut (Stream URL ke sath)
    // Example: https://your-stream-server.com/live/stream.mpd|Referer=https://tulnit.com&Origin=https://tulnit.com
    if (urlStr.includes('|')) {
      const parts = urlStr.split('|');
      const cleanUrl = parts[0].trim();
      const currentHeaders: Record<string, string> = {};
      let extractedRef = "";
      let extractedUA = "";

      const pipeParams = parts.slice(1).join('&').split('&');
      pipeParams.forEach(param => {
        const [k, ...vParts] = param.split('=');
        if (!k) return;
        const key = k.trim();
        const val = vParts.join('=').trim();
        const lKey = key.toLowerCase();

        if (lKey === 'referer' || lKey === 'referrer' || lKey === 'http-referrer' || lKey === 'http-referer') {
          currentHeaders['Referer'] = val;
          extractedRef = val;
        } else if (lKey === 'origin' || lKey === 'http-origin') {
          currentHeaders['Origin'] = val;
        } else if (lKey === 'user-agent' || lKey === 'ua' || lKey === 'http-user-agent') {
          currentHeaders['User-Agent'] = val;
          extractedUA = val;
        } else if (lKey === 'cookie' || lKey === 'http-cookie') {
          currentHeaders['Cookie'] = val;
        } else if (key) {
          currentHeaders[key] = val;
        }
      });

      const isDash = cleanUrl.toLowerCase().includes('.mpd');
      const isTs = /\.ts(\?|$|\|)/i.test(cleanUrl);
      const isHls = cleanUrl.toLowerCase().includes('.m3u8');

      setSources(prev => {
        const next = [...prev];
        if (!next[idx]) return prev;
        next[idx] = {
          ...next[idx],
          url: cleanUrl,
          type: isDash ? 'dash' : (isTs ? 'ts' : (isHls ? 'hls' : next[idx].type || 'hls')),
          mimeType: isDash ? 'application/dash+xml' : (isTs ? 'video/mp2t' : (isHls ? 'application/x-mpegURL' : next[idx].mimeType)),
          headers: { ...(next[idx].headers || {}), ...currentHeaders },
          referrer: extractedRef || next[idx].referrer || "",
          userAgent: extractedUA || next[idx].userAgent || ""
        };
        return next;
      });

      toast({
        title: "Pipe Parameters Detected!",
        description: `Headers and Referer loaded from URL.`
      });
      return;
    }

    const isDash = urlStr.toLowerCase().includes('.mpd');
    const isTs = /\.ts(\?|$|\|)/i.test(urlStr);
    const isHls = urlStr.toLowerCase().includes('.m3u8');

    setSources(prev => {
      const next = [...prev];
      if (!next[idx]) return prev;
      next[idx] = {
        ...next[idx],
        url: urlStr,
        type: isDash ? 'dash' : (isTs ? 'ts' : (isHls ? 'hls' : next[idx].type)),
        mimeType: isDash ? 'application/dash+xml' : (isTs ? 'video/mp2t' : (isHls ? 'application/x-mpegURL' : next[idx].mimeType))
      };
      return next;
    });
  };

  const toggleDrm = (idx: number, checked: boolean) => {
    setSources(prev => {
      const next = [...prev];
      if (!next[idx]) return prev;
      if (checked) {
        next[idx] = {
          ...next[idx],
          type: "dash",
          mimeType: "application/dash+xml",
          drm: { kid: "", key: "", licenseUrl: "", licenseType: "clearkey" }
        };
      } else {
        const copy = { ...next[idx] };
        delete copy.drm;
        next[idx] = copy;
      }
      return next;
    });
  };

  return (
    <Shell>
      <div className="space-y-6 animate-grow">
        <div className="flex flex-col md:flex-row gap-4 items-center justify-between">
          <div className="flex items-center gap-4 w-full md:w-auto">
            <div className="relative w-full md:w-96">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
              <Input placeholder="Search Channel..." value={search} onChange={(e) => setSearch(e.target.value)} className="pl-10" />
            </div>
            <Button 
              variant="outline" 
              size="icon" 
              onClick={() => resequenceAll()} 
              disabled={isFixingSequence}
              title="Compact Sequence (Fix All Gaps)"
              className={cn(isFixingSequence && "animate-pulse")}
            >
              {isFixingSequence ? <Loader2 className="w-4 h-4 animate-spin" /> : <RefreshCw className="w-4 h-4" />}
            </Button>
          </div>
          
          <div className="flex flex-wrap items-center gap-2 w-full md:w-auto">
            {!isSelectMode ? (
              <>
                <Button variant="outline" onClick={() => setIsM3uModalOpen(true)} className="gap-2 border-primary/40 text-primary hover:bg-primary/10">
                  <FileText className="w-4 h-4" /> M3U Feed
                </Button>
                <Button variant="outline" onClick={() => setIsSelectMode(true)} className="gap-2">
                  <CheckSquare className="w-4 h-4" /> Select Delete
                </Button>
                <Button onClick={() => { resetForm(); setIsModalOpen(true); }} className="gap-2">
                  <Plus className="w-4 h-4" /> Add Stream / Channel
                </Button>
              </>
            ) : (
              <div className="flex flex-wrap items-center gap-2 bg-secondary/20 p-2 rounded-xl border border-border/40">
                <Button variant="ghost" size="sm" onClick={() => { setIsSelectMode(false); setSelectedIds([]); }} className="gap-2">
                  <X className="w-4 h-4" /> Cancel
                </Button>
                
                <div className="h-6 w-px bg-border mx-2 hidden sm:block" />
                
                <div className="flex items-center gap-2">
                   <Input 
                     type="number" 
                     placeholder="From #" 
                     className="w-20 h-8 text-xs" 
                     value={rangeFrom} 
                     onChange={(e) => setRangeFrom(e.target.value === "" ? "" : Number(e.target.value))}
                   />
                   <ArrowRight className="w-3 h-3 text-muted-foreground" />
                   <Input 
                     type="number" 
                     placeholder="To #" 
                     className="w-20 h-8 text-xs" 
                     value={rangeTo} 
                     onChange={(e) => setRangeTo(e.target.value === "" ? "" : Number(e.target.value))}
                   />
                   <Button variant="destructive" size="sm" onClick={handleRangeDelete} disabled={isDeletingBulk} className="h-8 gap-1">
                     {isDeletingBulk ? <Loader2 className="w-3 h-3 animate-spin" /> : <Trash className="w-3 h-3" />}
                     Range
                   </Button>
                </div>

                <div className="h-6 w-px bg-border mx-2 hidden sm:block" />

                <Button variant="outline" size="sm" onClick={selectAll} className="gap-2 h-8">
                  {selectedIds.length === sortedChannelsList.length && sortedChannelsList.length > 0 ? <Square className="w-4 h-4" /> : <CheckSquare className="w-4 h-4" />}
                  {selectedIds.length === sortedChannelsList.length && sortedChannelsList.length > 0 ? "None" : "All"}
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => handleBulkWatermark(channels.filter((c) => selectedIds.includes(c.id)), true)}
                  disabled={selectedIds.length === 0 || isBulkUpdatingWatermark}
                  className="gap-1 h-8 border-emerald-500/40 text-emerald-700 dark:text-emerald-400 hover:bg-emerald-500/10"
                >
                  <Stamp className="w-3.5 h-3.5" /> WM ON
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => handleBulkWatermark(channels.filter((c) => selectedIds.includes(c.id)), false)}
                  disabled={selectedIds.length === 0 || isBulkUpdatingWatermark}
                  className="gap-1 h-8"
                >
                  <Stamp className="w-3.5 h-3.5" /> WM OFF
                </Button>
                <Button variant="destructive" size="sm" onClick={handleBulkDelete} disabled={selectedIds.length === 0 || isDeletingBulk} className="gap-2 h-8">
                  {isDeletingBulk ? <Loader2 className="w-3 h-3 animate-spin" /> : <Trash className="w-3 h-3" />}
                  ({selectedIds.length})
                </Button>
              </div>
            )}
          </div>
        </div>

        {/* Global Firebase Watermark Control */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-xl border border-border/60 bg-card px-4 py-3 shadow-sm">
          <div className="flex items-center gap-3">
            <div className={cn(
              "p-2 rounded-lg border",
              globalWatermarkEnabled
                ? "bg-emerald-500/10 border-emerald-500/30 text-emerald-600 dark:text-emerald-400"
                : "bg-secondary border-border/60 text-muted-foreground"
            )}>
              <Database className="w-4 h-4" />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <p className="text-sm font-bold text-foreground">Firebase Master Watermark</p>
                <span className={cn(
                  "text-[10px] font-bold uppercase px-1.5 py-0.5 rounded border",
                  globalWatermarkEnabled
                    ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border-emerald-500/30"
                    : "bg-secondary text-muted-foreground border-border/60"
                )}>
                  {globalWatermarkEnabled ? "ON" : "OFF"}
                </span>
                <span className="text-[10px] font-mono text-muted-foreground">settings/watermark</span>
              </div>
              <p className="text-xs text-muted-foreground">
                {missingWmFieldCount > 0 || !globalWatermarkExists
                  ? `${missingWmFieldCount} channel(s) missing watermarkEnabled field in Firestore.`
                  : "All channel records and global setting are synced in Firestore."}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {(missingWmFieldCount > 0 || !globalWatermarkExists) && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={isSyncingWatermarkFields}
                onClick={handleSyncMissingWatermarkToFirebase}
                className="h-8 gap-1.5 text-xs border-primary/40 text-primary hover:bg-primary/10"
              >
                {isSyncingWatermarkFields ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />}
                Sync to Firebase{missingWmFieldCount > 0 ? ` (${missingWmFieldCount})` : ""}
              </Button>
            )}
            <div className="flex items-center gap-2 pl-2 border-l border-border/60">
              <span className="text-[11px] font-bold uppercase text-muted-foreground">
                {isUpdatingGlobalWatermark ? "Saving..." : globalWatermarkEnabled ? "ON" : "OFF"}
              </span>
              <Switch
                checked={globalWatermarkEnabled}
                disabled={isUpdatingGlobalWatermark}
                onCheckedChange={handleToggleGlobalWatermark}
                aria-label="Global Firebase watermark toggle"
              />
            </div>
          </div>
        </div>

        {/* Stream Type & Watermark Filter Strip */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            {(
              [
                { id: "ALL", label: `All (${channels.length})` },
                { id: "TS", label: `TS (${tsChannelsCount})` },
                { id: "WM_ON", label: `Watermark ON (${wmOnCount})` },
                { id: "WM_OFF", label: `Watermark OFF (${wmOffCount})` },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setStreamFilter(tab.id)}
                className={cn(
                  "px-3 py-1.5 rounded-lg text-xs font-bold border transition-colors",
                  streamFilter === tab.id
                    ? "bg-primary text-primary-foreground border-primary shadow-sm"
                    : "bg-card text-muted-foreground border-border/60 hover:bg-secondary/60 hover:text-foreground"
                )}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {!isSelectMode && streamFilter === "TS" && sortedChannelsList.length > 0 && (
            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={isBulkUpdatingWatermark}
                onClick={() => handleBulkWatermark(sortedChannelsList, true)}
                className="h-8 gap-1.5 text-xs border-emerald-500/40 text-emerald-700 dark:text-emerald-400 hover:bg-emerald-500/10"
              >
                <Stamp className="w-3.5 h-3.5" /> All TS WM ON
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={isBulkUpdatingWatermark}
                onClick={() => handleBulkWatermark(sortedChannelsList, false)}
                className="h-8 gap-1.5 text-xs"
              >
                <Stamp className="w-3.5 h-3.5" /> All TS WM OFF
              </Button>
            </div>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-6">
          {sortedChannelsList.map((channel) => {
            const streamBadge = getStreamBadge(channel);
            const wmOn = Boolean(channel.watermarkEnabled);
            const isTogglingWm = Boolean(togglingWatermarkIds[channel.id]);

            return (
              <Card 
                key={channel.id} 
                draggable={!isSelectMode}
                onDragStart={(e) => handleDragStart(e, channel.id)}
                onDragOver={handleDragOver}
                onDrop={(e) => handleDrop(e, channel.id)}
                onClick={() => isSelectMode && toggleSelection(channel.id)}
                className={cn(
                  "group overflow-hidden border-border/40 transition-all cursor-grab active:cursor-grabbing",
                  !isSelectMode && "hover:border-primary/50",
                  draggedChannelId === channel.id && "opacity-50 border-dashed",
                  isSelectMode && "cursor-pointer ring-offset-background",
                  isSelectMode && selectedIds.includes(channel.id) && "ring-2 ring-primary border-primary"
                )}
              >
                <div className="aspect-video relative bg-black/40 flex items-center justify-center overflow-hidden">
                  <ChannelLogoDisplay url={channel.logoUrl || channel.img} name={channel.name} />
                  
                  {isSelectMode && (
                    <div className="absolute top-2 right-2 z-10">
                      <div className={cn(
                        "w-6 h-6 rounded-md border-2 flex items-center justify-center transition-colors",
                        selectedIds.includes(channel.id) ? "bg-primary border-primary" : "bg-black/50 border-white/50"
                      )}>
                        {selectedIds.includes(channel.id) && <Plus className="w-4 h-4 text-white rotate-45" />}
                      </div>
                    </div>
                  )}

                  <div className="absolute top-2 right-2 flex flex-col gap-1 items-end">
                    {!isSelectMode && (
                      <span className="bg-background/80 backdrop-blur px-2 py-1 rounded text-[10px] font-bold uppercase tracking-wider">
                        {channel.category || "General"}
                      </span>
                    )}
                    {!isSelectMode && (
                      <span
                        className={cn(
                          "px-2 py-0.5 rounded text-[10px] font-extrabold uppercase tracking-wider backdrop-blur border",
                          streamBadge === "TS"
                            ? "bg-amber-500/90 text-white keep-white border-amber-400/50"
                            : streamBadge === "DASH"
                              ? "bg-indigo-600/90 text-white keep-white border-indigo-400/50"
                              : "bg-sky-600/90 text-white keep-white border-sky-400/50"
                        )}
                      >
                        {streamBadge}
                      </span>
                    )}
                  </div>
                  {channel.channelNumber !== undefined && (
                    <div className="absolute top-2 left-2 flex items-center gap-2">
                      <span className="bg-primary/90 text-primary-foreground px-2 py-1 rounded text-[10px] font-bold">#{channel.channelNumber}</span>
                      {!isSelectMode && <GripVertical className="w-3 h-3 text-white/40 group-hover:text-white/80 transition-colors" />}
                    </div>
                  )}
                  {wmOn && (
                    <div className="absolute bottom-2 left-2">
                      <span className="inline-flex items-center gap-1 bg-emerald-600/90 text-white keep-white px-2 py-0.5 rounded text-[10px] font-extrabold uppercase tracking-wider shadow-sm">
                        <Stamp className="w-2.5 h-2.5" /> WM ON
                      </span>
                    </div>
                  )}
                </div>
                <CardContent className="p-4 space-y-3">
                  <div className="flex justify-between items-start gap-2">
                    <div className="min-w-0">
                      <h3 className="font-bold text-base line-clamp-1">{channel.name}</h3>
                      <p className="text-xs text-muted-foreground line-clamp-1">{channel.description || "Live stream"}</p>
                    </div>
                    {!isSelectMode && (
                      <div className="flex gap-1 shrink-0">
                        <Button variant="ghost" size="icon" className="h-8 w-8" onClick={(e) => { e.stopPropagation(); editChannel(channel); }}><Edit2 className="w-3 h-3" /></Button>
                        <Button variant="ghost" size="icon" className="h-8 w-8 hover:text-destructive" onClick={(e) => { e.stopPropagation(); handleDelete(channel.id); }}><Trash2 className="w-3 h-3" /></Button>
                      </div>
                    )}
                  </div>

                  {/* Per-Channel Watermark ON / OFF Control */}
                  <div
                    onClick={(e) => e.stopPropagation()}
                    className={cn(
                      "flex items-center justify-between gap-2 px-3 py-2 rounded-lg border transition-colors",
                      wmOn
                        ? "bg-emerald-500/10 border-emerald-500/35"
                        : "bg-secondary/40 border-border"
                    )}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <Stamp className={cn("w-3.5 h-3.5 shrink-0", wmOn ? "text-emerald-600 dark:text-emerald-400" : "text-muted-foreground")} />
                      <span className="text-xs font-semibold text-foreground truncate">Watermark</span>
                      <span
                        className={cn(
                          "text-[10px] font-semibold px-1.5 py-0.5 rounded uppercase",
                          wmOn
                            ? "bg-emerald-600 text-white keep-white"
                            : "bg-muted text-muted-foreground"
                        )}
                      >
                        {wmOn ? "ON" : "OFF"}
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {isTogglingWm && <Loader2 className="w-3 h-3 animate-spin text-primary" />}
                      <Switch
                        checked={wmOn}
                        disabled={isTogglingWm}
                        onCheckedChange={(checked) => handleToggleWatermark(channel, checked)}
                        aria-label={`Toggle watermark for ${channel.name}`}
                      />
                    </div>
                  </div>

                  {/* Per-Source Watermark ON / OFF Controls */}
                  {Array.isArray(channel.sources) && channel.sources.length > 0 && (
                    <div
                      onClick={(e) => e.stopPropagation()}
                      className="rounded-lg border border-border divide-y divide-border overflow-hidden bg-background/50"
                    >
                      {channel.sources.map((src, sIdx) => {
                        const srcWmOn =
                          typeof src.watermarkEnabled === "boolean"
                            ? src.watermarkEnabled
                            : wmOn;
                        const srcKey = `${channel.id}:${sIdx}`;
                        const isTogglingSrc = Boolean(togglingSourceWmKeys[srcKey]);
                        const srcName = src.name || `Server ${sIdx + 1}`;
                        return (
                          <div
                            key={sIdx}
                            className="flex items-center justify-between gap-2 px-2.5 py-1.5"
                          >
                            <div className="flex items-center gap-1.5 min-w-0 text-[11px]">
                              <span className="font-medium text-foreground truncate">{srcName}</span>
                              <span className="text-muted-foreground uppercase font-mono text-[10px] shrink-0">
                                · {(src.type || "hls").toUpperCase()}
                              </span>
                            </div>
                            <div className="flex items-center gap-1.5 shrink-0">
                              <span
                                className={cn(
                                  "text-[10px] font-medium font-mono",
                                  srcWmOn
                                    ? "text-emerald-700 dark:text-emerald-400"
                                    : "text-muted-foreground"
                                )}
                              >
                                {isTogglingSrc ? "..." : srcWmOn ? "ON" : "OFF"}
                              </span>
                              <Switch
                                checked={srcWmOn}
                                disabled={isTogglingSrc}
                                onCheckedChange={(checked) =>
                                  handleToggleSourceWatermark(channel, sIdx, checked)
                                }
                                aria-label={`Toggle watermark for ${channel.name} ${srcName}`}
                                className="scale-75 origin-right"
                              />
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </CardContent>
              </Card>
            );
          })}
        </div>

        <Dialog open={isModalOpen} onOpenChange={setIsModalOpen}>
          <DialogContent className="sm:max-w-2xl max-h-[90vh] overflow-auto">
            <DialogHeader><DialogTitle>{editingChannel ? "Edit Stream / Channel" : "Add New Stream / Channel"}</DialogTitle></DialogHeader>
            <div className="space-y-6 py-4">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="space-y-2">
                  <label className="text-sm font-medium">Channel Name</label>
                  <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. HBO HD" />
                </div>
                <div className="space-y-2">
                  <label className="text-sm font-medium">Category</label>
                  <Select value={categoryId} onValueChange={setCategoryId}>
                    <SelectTrigger><SelectValue placeholder="Select Category" /></SelectTrigger>
                    <SelectContent>
                      {categories.map(cat => (
                        <SelectItem key={cat.id} value={cat.id}>{cat.name}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="space-y-2">
                  <label className="text-sm font-medium">Channel Number</label>
                  <Input 
                    type="number" 
                    value={channelNumber} 
                    onChange={(e) => setChannelNumber(e.target.value ? Number(e.target.value) : "")} 
                    placeholder="Auto-assigned if empty"
                  />
                  <p className="text-[10px] text-muted-foreground">The list will automatically re-sequence to fill any gaps.</p>
                </div>
                <div className="space-y-2">
                  <label className="text-sm font-medium">Preferred Player</label>
                  <Select value={player} onValueChange={(val: any) => setPlayer(val)}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="shaka">Shaka Player</SelectItem>
                      <SelectItem value="vlc">VLC Player</SelectItem>
                      <SelectItem value="expo">Expo Player</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <label className="text-sm font-medium">Channel Logo</label>
                    {logoUrl && (
                      <button 
                        type="button" 
                        onClick={() => setLogoUrl("")} 
                        className="text-xs text-destructive hover:underline"
                      >
                        Remove
                      </button>
                    )}
                  </div>
                  <div className="flex gap-2 items-center">
                    <Input 
                      value={logoUrl.startsWith('data:') ? '✓ Image uploaded from device' : logoUrl} 
                      onChange={(e) => setLogoUrl(e.target.value)} 
                      placeholder="https://... or choose file" 
                      className="flex-1 text-xs" 
                      readOnly={logoUrl.startsWith('data:')}
                    />
                    <label className="shrink-0">
                      <input 
                        type="file" 
                        accept="image/png,image/jpeg,image/webp,image/svg+xml" 
                        onChange={handleLogoUpload} 
                        className="hidden" 
                        disabled={isUploadingLogo}
                      />
                      <span className="inline-flex items-center justify-center p-2 rounded-md border border-input bg-background hover:bg-accent text-xs cursor-pointer h-9 px-3 gap-1.5 font-medium">
                        {isUploadingLogo ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Upload className="w-3.5 h-3.5 text-primary" />}
                        Upload
                      </span>
                    </label>
                    <div className="w-10 h-10 border rounded-lg flex items-center justify-center bg-secondary/30 overflow-hidden shrink-0">
                      {logoUrl ? (
                        <img 
                          src={normalizeImageUrl(logoUrl)} 
                          alt="Logo" 
                          referrerPolicy="no-referrer" 
                          className="max-w-full max-h-full object-contain" 
                        />
                      ) : (
                        <ImageIcon className="w-4 h-4 text-muted-foreground" />
                      )}
                    </div>
                  </div>
                </div>
                <div className="space-y-2">
                  <label className="text-sm font-medium flex items-center gap-2">
                    <FileText className="w-4 h-4 text-primary" /> EPG Link (Electronic Program Guide)
                  </label>
                  <Input 
                    value={epgUrl} 
                    onChange={(e) => setEpgUrl(e.target.value)} 
                    placeholder="XMLTV URL or EPG ID" 
                  />
                </div>
              </div>

              {/* Channel Watermark ON / OFF Setting */}
              <div
                className={cn(
                  "flex items-center justify-between gap-4 p-4 rounded-xl border transition-colors",
                  watermarkEnabled
                    ? "bg-emerald-500/10 border-emerald-500/40"
                    : "bg-secondary/20 border-border/50"
                )}
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div
                    className={cn(
                      "w-10 h-10 rounded-xl flex items-center justify-center shrink-0 border",
                      watermarkEnabled
                        ? "bg-emerald-600/15 border-emerald-500/40 text-emerald-600 dark:text-emerald-400"
                        : "bg-background border-border/60 text-muted-foreground"
                    )}
                  >
                    <Stamp className="w-5 h-5" />
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <p className="text-sm font-bold text-foreground">Channel Watermark</p>
                      <span
                        className={cn(
                          "text-[10px] font-extrabold px-2 py-0.5 rounded uppercase",
                          watermarkEnabled
                            ? "bg-emerald-600 text-white keep-white"
                            : "bg-muted text-muted-foreground"
                        )}
                      >
                        {watermarkEnabled ? "ON" : "OFF"}
                      </span>
                    </div>
                    <p className="text-[11px] text-muted-foreground">
                      Enable or disable watermark overlay for this channel (TS / HLS / DASH).
                    </p>
                  </div>
                </div>
                <Switch
                  checked={watermarkEnabled}
                  onCheckedChange={setWatermarkEnabled}
                  aria-label="Channel watermark toggle"
                />
              </div>

              <div className="space-y-4 pt-4 border-t border-border/40">
                <div className="flex items-center justify-between">
                  <div>
                    <h4 className="text-sm font-bold uppercase text-primary">Stream Sources</h4>
                    <p className="text-[11px] text-muted-foreground">KODIPROP, EXTVLCOPT & Pipe parameters support</p>
                  </div>
                  <Button type="button" variant="outline" size="sm" onClick={addSource} className="gap-1.5 text-xs">
                    <Plus className="w-3.5 h-3.5" /> Add Server
                  </Button>
                </div>
                {sources.map((src, idx) => (
                  <div key={idx} className="p-4 border border-border/40 rounded-xl space-y-4 bg-secondary/10 relative">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="w-5 h-5 rounded-full bg-primary/15 text-primary text-[11px] font-semibold flex items-center justify-center">
                          {idx + 1}
                        </span>
                        <p className="text-xs font-semibold uppercase text-foreground">
                          {src.name || `Server ${idx + 1}`}
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-3">
                        <div className="flex items-center gap-1.5">
                          <Stamp className={cn("w-3.5 h-3.5", src.watermarkEnabled ? "text-emerald-600 dark:text-emerald-400" : "text-muted-foreground")} />
                          <span className="text-xs font-medium text-foreground">
                            Watermark
                          </span>
                          <span
                            className={cn(
                              "text-[10px] font-mono font-semibold",
                              src.watermarkEnabled ? "text-emerald-700 dark:text-emerald-400" : "text-muted-foreground"
                            )}
                          >
                            {src.watermarkEnabled ? "ON" : "OFF"}
                          </span>
                          <Switch
                            checked={Boolean(src.watermarkEnabled)}
                            onCheckedChange={(checked) => updateSource(idx, { watermarkEnabled: checked })}
                            aria-label={`Toggle watermark for source ${idx + 1}`}
                            className="scale-90"
                          />
                        </div>
                        <div className="flex items-center gap-1.5">
                          <Checkbox id={`drm-${idx}`} checked={!!src.drm} onCheckedChange={(checked) => toggleDrm(idx, checked as boolean)} />
                          <label htmlFor={`drm-${idx}`} className="text-xs font-medium cursor-pointer">DRM / ClearKey</label>
                        </div>
                        {sources.length > 1 && (
                          <Button 
                            type="button" 
                            variant="ghost" 
                            size="sm" 
                            onClick={() => removeSource(idx)}
                            className="h-7 px-2 text-destructive hover:text-destructive hover:bg-destructive/10 text-xs gap-1"
                          >
                            <Trash2 className="w-3.5 h-3.5" /> Remove
                          </Button>
                        )}
                      </div>
                    </div>
                    
                    <div className="space-y-3">
                      <div>
                        <div className="flex justify-between items-center mb-1">
                          <label className="text-[11px] font-medium text-muted-foreground">
                            Stream URL <span className="text-[10px] text-primary/80">(Supports pipe: url|Referer=...&Origin=...)</span>
                          </label>
                        </div>
                        <Input 
                          placeholder="https://your-stream-server.com/live/stream.mpd" 
                          value={src.url || ""} 
                          onChange={(e) => handleStreamUrlChange(idx, e.target.value)} 
                        />
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div>
                          <label className="text-[10px] text-muted-foreground block mb-1 font-mono">http-referrer= (Referer)</label>
                          <Input 
                            placeholder="https://tulnit.com" 
                            className="h-8 text-xs font-mono" 
                            value={src.referrer || src.headers?.Referer || ""} 
                            onChange={(e) => {
                              const val = e.target.value;
                              updateSource(idx, {
                                referrer: val,
                                headers: { ...(src.headers || {}), Referer: val }
                              });
                            }} 
                          />
                        </div>
                        <div>
                          <label className="text-[10px] text-muted-foreground block mb-1 font-mono">http-origin= (Origin)</label>
                          <Input 
                            placeholder="https://tulnit.com" 
                            className="h-8 text-xs font-mono" 
                            value={src.headers?.Origin || ""} 
                            onChange={(e) => {
                              const val = e.target.value;
                              updateSource(idx, {
                                headers: { ...(src.headers || {}), Origin: val }
                              });
                            }} 
                          />
                        </div>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                        <div>
                          <label className="text-[10px] text-muted-foreground block mb-1 font-mono">User Agent (Optional)</label>
                          <Input 
                            placeholder="Mozilla/5.0 (Windows NT 10.0; Win64; x64)..." 
                            className="h-8 text-xs font-mono" 
                            value={src.userAgent || src.headers?.['User-Agent'] || ""} 
                            onChange={(e) => {
                              const val = e.target.value;
                              updateSource(idx, {
                                userAgent: val,
                                headers: { ...(src.headers || {}), 'User-Agent': val }
                              });
                            }} 
                          />
                        </div>
                        <div>
                          <label className="text-[10px] text-muted-foreground block mb-1 font-mono">http-cookie= (Token / Cookie)</label>
                          <Input 
                            placeholder="hdnea=... or __hdnea__=..." 
                            className="h-8 text-xs font-mono" 
                            value={src.headers?.Cookie || src.headers?.cookie || ""} 
                            onChange={(e) => {
                              const val = e.target.value;
                              updateSource(idx, {
                                headers: { ...(src.headers || {}), Cookie: val }
                              });
                            }} 
                          />
                        </div>
                        <div>
                          <label className="text-[10px] text-muted-foreground block mb-1 font-mono">#KODIPROP:mimetype=</label>
                          <Select 
                            value={src.mimeType || (src.type === 'dash' ? 'application/dash+xml' : 'application/x-mpegURL')} 
                            onValueChange={(val) => updateSource(idx, { mimeType: val })}
                          >
                            <SelectTrigger className="h-8 text-xs font-mono"><SelectValue /></SelectTrigger>
                            <SelectContent>
                              <SelectItem value="application/dash+xml">application/dash+xml (DASH)</SelectItem>
                              <SelectItem value="application/x-mpegURL">application/x-mpegURL (HLS)</SelectItem>
                              <SelectItem value="video/mp2t">video/mp2t (TS)</SelectItem>
                            </SelectContent>
                          </Select>
                        </div>
                      </div>
                    </div>

                    {src.drm && (
                      <div className="p-3 bg-secondary/30 border border-primary/20 rounded-lg space-y-3">
                        <div className="flex items-center justify-between">
                          <span className="text-[11px] font-bold uppercase text-primary">DRM Protection / ClearKey</span>
                          <div className="w-36">
                            <Select 
                              value={src.drm.licenseType || "clearkey"} 
                              onValueChange={(val) => updateSource(idx, { drm: { licenseType: val } })}
                            >
                              <SelectTrigger className="h-7 text-xs"><SelectValue placeholder="License Type" /></SelectTrigger>
                              <SelectContent>
                                <SelectItem value="clearkey">ClearKey</SelectItem>
                                <SelectItem value="widevine">Widevine</SelectItem>
                                <SelectItem value="playready">PlayReady</SelectItem>
                              </SelectContent>
                            </Select>
                          </div>
                        </div>

                        <Input 
                          placeholder="License URL (Optional for ClearKey KID:KEY)" 
                          className="h-8 text-xs font-mono" 
                          value={src.drm.licenseUrl || ""} 
                          onChange={(e) => updateSource(idx, { drm: { licenseUrl: e.target.value } })} 
                        />
                        <div className="grid grid-cols-2 gap-3">
                          <Input 
                            placeholder="KID (Key ID)" 
                            className="h-8 text-xs font-mono" 
                            value={src.drm.kid || ""} 
                            onChange={(e) => updateSource(idx, { drm: { kid: e.target.value } })} 
                          />
                          <Input 
                            placeholder="Key (Encryption Key)" 
                            className="h-8 text-xs font-mono" 
                            value={src.drm.key || ""} 
                            onChange={(e) => updateSource(idx, { drm: { key: e.target.value } })} 
                          />
                        </div>
                      </div>
                    )}

                    <div className="flex items-center gap-2">
                      <Select 
                        value={src.type || "hls"} 
                        onValueChange={(val: any) => updateSource(idx, { 
                          type: val,
                          mimeType: val === 'dash' ? 'application/dash+xml' : (val === 'ts' ? 'video/mp2t' : 'application/x-mpegURL')
                        })}
                      >
                        <SelectTrigger className="h-8 w-24"><SelectValue /></SelectTrigger>
                        <SelectContent>
                          <SelectItem value="hls">HLS</SelectItem>
                          <SelectItem value="dash">DASH</SelectItem>
                          <SelectItem value="ts">TS</SelectItem>
                        </SelectContent>
                      </Select>
                      <Input 
                        placeholder="Source Name (e.g. Server 1)" 
                        className="h-8 flex-1" 
                        value={src.name || ""} 
                        onChange={(e) => updateSource(idx, { name: e.target.value })} 
                      />
                    </div>
                  </div>
                ))}
              </div>
            </div>
            <DialogFooter>
              <Button onClick={handleSave} disabled={isSaving} className="w-full gap-2">
                {isSaving && <Loader2 className="w-4 h-4 animate-spin" />}
                {isSaving ? "Saving Stream..." : (editingChannel ? "Update Stream / Channel" : "Save Stream / Channel")}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        {/* M3U FEED MODAL */}
        <Dialog open={isM3uModalOpen} onOpenChange={setIsM3uModalOpen}>
          <DialogContent className="max-w-2xl bg-card border-border/40">
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2 text-primary font-bold">
                <FileText className="w-5 h-5 text-primary" />
                Live M3U Playlist Feed (KODIPROP & Referer Configured)
              </DialogTitle>
            </DialogHeader>

            <div className="space-y-4 py-2">
              <p className="text-xs text-muted-foreground">
                Apne Kodi, IPTV Player, VLC, ya OTT player ke liye direct dynamic M3U link use karein. Isme <code className="text-primary">#KODIPROP:inputstream.adaptive.manifest_headers</code>, <code className="text-primary">#KODIPROP:mimetype</code>, aur <code className="text-primary">#EXTVLCOPT:http-referrer</code> auto-generate hote hain:
              </p>

              <div className="p-3 bg-secondary/30 rounded-lg border border-border/40 space-y-2">
                <label className="text-xs font-semibold text-foreground">Direct Database M3U Feed</label>
                <div className="flex gap-2">
                  <Input 
                    readOnly 
                    value={typeof window !== 'undefined' ? `${window.location.origin}/api/playlist/m3u` : '/api/playlist/m3u'} 
                    className="h-9 text-xs font-mono bg-background"
                  />
                  <Button 
                    variant="outline" 
                    size="sm" 
                    onClick={() => {
                      if (typeof window !== 'undefined') {
                        navigator.clipboard.writeText(`${window.location.origin}/api/playlist/m3u`);
                        setIsCopiedM3u(true);
                        setTimeout(() => setIsCopiedM3u(false), 2000);
                        toast({ title: "M3U Link Copied!", description: "Copied to clipboard." });
                      }
                    }}
                    className="gap-1.5 shrink-0"
                  >
                    {isCopiedM3u ? <Check className="w-4 h-4 text-emerald-400" /> : <Copy className="w-4 h-4" />}
                    {isCopiedM3u ? "Copied" : "Copy"}
                  </Button>
                  <Button 
                    size="sm" 
                    onClick={() => {
                      if (typeof window !== 'undefined') {
                        window.open('/api/playlist/m3u', '_blank');
                      }
                    }}
                    className="gap-1.5 shrink-0"
                  >
                    <Download className="w-4 h-4" /> Download .m3u
                  </Button>
                </div>
              </div>

              <div className="p-3 bg-primary/5 rounded-lg border border-primary/20 space-y-2">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-semibold text-primary">Live Worker Feed Converter (JSON to M3U URL)</label>
                  <span className="text-[10px] bg-primary/10 text-primary font-bold px-1.5 py-0.5 rounded">Dynamic</span>
                </div>
                <div className="flex gap-2">
                  <Input 
                    readOnly 
                    value={typeof window !== 'undefined' ? `${window.location.origin}/api/playlist/m3u?url=https://yashuu1.streamxlive.workers.dev/` : '/api/playlist/m3u?url=https://yashuu1.streamxlive.workers.dev/'} 
                    className="h-9 text-xs font-mono bg-background"
                  />
                  <Button 
                    variant="outline" 
                    size="sm" 
                    onClick={() => {
                      if (typeof window !== 'undefined') {
                        navigator.clipboard.writeText(`${window.location.origin}/api/playlist/m3u?url=https://yashuu1.streamxlive.workers.dev/`);
                        toast({ title: "Worker M3U Link Copied!", description: "Direct feed link ready for IPTV apps." });
                      }
                    }}
                    className="gap-1.5 shrink-0"
                  >
                    <Copy className="w-4 h-4" /> Copy Feed
                  </Button>
                </div>
                <p className="text-[10px] text-muted-foreground">
                  Is URL ko direct Kisi bhi IPTV App (Kodi, OTT Navigator, VLC, TiviMate) me daalne par Worker ka JSON auto-convert hokar M3U format me play hoga.
                </p>
              </div>

              <div className="space-y-2">
                <label className="text-xs font-semibold text-muted-foreground uppercase">Supported Methods Configured:</label>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs">
                  <div className="p-2.5 bg-secondary/20 rounded-md border border-border/30">
                    <p className="font-bold text-primary mb-1">Tareeqa 1: Firestore</p>
                    <p className="text-[11px] text-muted-foreground">Document me <code className="text-foreground">headers</code>, <code className="text-foreground">mimeType</code>, aur <code className="text-foreground">drm</code> map direct save hota hai.</p>
                  </div>
                  <div className="p-2.5 bg-secondary/20 rounded-md border border-border/30">
                    <p className="font-bold text-primary mb-1">Tareeqa 2: M3U Feed</p>
                    <p className="text-[11px] text-muted-foreground">M3U feed me <code className="text-foreground">#KODIPROP</code> manifest_headers & mimetype auto-output hote hain.</p>
                  </div>
                  <div className="p-2.5 bg-secondary/20 rounded-md border border-border/30">
                    <p className="font-bold text-primary mb-1">Tareeqa 3: Pipe (|)</p>
                    <p className="text-[11px] text-muted-foreground">Stream URL me <code className="text-foreground">|Referer=...&Origin=...</code> lagane par auto-detect ho jata hai.</p>
                  </div>
                </div>
              </div>
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={() => setIsM3uModalOpen(false)}>Close</Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </div>
    </Shell>
  );
}
