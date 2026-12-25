"use client";

import { useEffect, useState, useMemo } from "react";
import { Shell } from "@/components/layout/Shell";
import { 
  Plus, Search, PlaySquare, Trash2, 
  Loader2, Edit2, X,
  CheckCircle2, ListFilter, Download, Layers,
  Tv, Database, Globe, Settings2, KeyRound, ShieldCheck,
  FileCode2, Filter, Stamp
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { 
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogDescription 
} from "@/components/ui/dialog";
import { 
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue 
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { db, auth } from "@/lib/firebase";
import { signInAnonymously } from "firebase/auth";
import { 
  collection, onSnapshot, addDoc, deleteDoc, doc, updateDoc, 
  serverTimestamp, writeBatch, getDocs, query, where 
} from "firebase/firestore";
import { Playlist, Category, Channel, ChannelSource, ExternalChannel } from "@/types";
import { useToast } from "@/hooks/use-toast";
import { useAuth } from "@/hooks/use-auth";
import { cn } from "@/lib/utils";
import { parsePlaylistContent, ParsedChannel } from "@/lib/playlist-parser";

/**
 * Strips all undefined fields recursively from objects and arrays so Firestore never throws
 * "Unsupported field value: undefined"
 */
function cleanForFirestore<T>(val: T): T {
  if (val === undefined) return null as any;
  if (val === null || typeof val !== 'object') return val;
  if (val instanceof Date) return val;
  if ((val as any)._methodName || (val as any).constructor?.name === 'FieldValue') return val;

  if (Array.isArray(val)) {
    return val
      .filter((item) => item !== undefined)
      .map((item) => cleanForFirestore(item)) as any;
  }

  const result: Record<string, any> = {};
  for (const [key, v] of Object.entries(val as Record<string, any>)) {
    if (v !== undefined) {
      result[key] = cleanForFirestore(v);
    }
  }
  return result as T;
}

export default function PlaylistsPage() {
  const { user: currentUser, isLoading: isAuthLoading } = useAuth();
  const [playlists, setPlaylists] = useState<Playlist[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  
  // Modals
  const [isAddOpen, setIsAddOpen] = useState(false);
  const [isEditOpen, setIsEditOpen] = useState(false);
  const [isViewOpen, setIsViewOpen] = useState(false);
  const [isSelectedViewOpen, setIsSelectedViewOpen] = useState(false);
  const [isImportedManagerOpen, setIsImportedViewOpen] = useState(false);
  const [isRawPasteOpen, setIsRawPasteOpen] = useState(false);
  
  // State
  const [isSyncing, setIsSyncing] = useState<string | null>(null);
  const [selectedPlaylist, setSelectedPlaylist] = useState<Playlist | null>(null);
  const [managedChannels, setManagedChannels] = useState<Channel[]>([]);
  
  // Form State
  const [name, setName] = useState("");
  const [url, setUrl] = useState("");
  const [syncStrategy, setSyncStrategy] = useState<'IMPORT' | 'EXTERNAL'>('IMPORT');
  const [defaultPlayer, setDefaultPlayer] = useState<'shaka' | 'vlc' | 'expo'>('shaka');
  const [rawContent, setRawContent] = useState("");

  // Preview / Selection State
  const [previewChannels, setPreviewChannels] = useState<(ParsedChannel & { previewId: number })[]>([]);
  const [selectedPreviewIds, setSelectedPreviewIds] = useState<number[]>([]);
  const [previewSearch, setPreviewSearch] = useState("");
  const [groupFilter, setGroupFilter] = useState<string>("ALL");
  const [targetCategoryId, setTargetCategoryId] = useState("");
  const [isPreviewLoading, setIsPreviewLoading] = useState(false);
  const [displayCount, setDisplayCount] = useState(90);
  
  const { toast } = useToast();

  useEffect(() => {
    if (isAuthLoading || currentUser?.role !== 'SUPER_ADMIN') return;
    
    const unsub = onSnapshot(collection(db, "playlists"), (snap) => {
      setPlaylists(snap.docs.map(d => ({ id: d.id, ...d.data() } as Playlist)));
    });
    const unsubCat = onSnapshot(collection(db, "categories"), (snap) => {
      setCategories(snap.docs.map(d => ({ id: d.id, ...d.data() } as Category)));
    });
    return () => { unsub(); unsubCat(); };
  }, [currentUser, isAuthLoading]);

  // Handle real-time sync for the Imported Manager
  useEffect(() => {
    if (!isImportedManagerOpen || !selectedPlaylist) return;

    const q = query(collection(db, "channels"), where("playlistId", "==", selectedPlaylist.id));
    const unsub = onSnapshot(q, (snap) => {
      setManagedChannels(snap.docs.map(d => ({ id: d.id, ...d.data() } as Channel)));
    });
    return () => unsub();
  }, [isImportedManagerOpen, selectedPlaylist]);

  const handlePreview = async (playlist: Playlist) => {
    setSelectedPlaylist(playlist);
    setTargetCategoryId(playlist.categoryId || (categories[0]?.id || ""));
    setIsPreviewLoading(true);
    setIsViewOpen(true);
    setPreviewChannels([]);
    setSelectedPreviewIds([]);
    setGroupFilter("ALL");
    setDisplayCount(90);

    try {
      const proxyUrl = `/api/proxy/playlist?url=${encodeURIComponent(playlist.url)}`;
      const response = await fetch(proxyUrl);
      
      if (!response.ok) {
        const errorData = await response.json().catch(() => ({}));
        throw new Error(errorData.error || "Could not fetch playlist. Check URL or internet access.");
      }
      
      const text = await response.text();
      const channels = parsePlaylistContent(text);

      if (channels.length === 0) {
        toast({
          variant: "destructive",
          title: "No Streams Found",
          description: "Could not find any channels in this feed. Ensure URL returns valid JSON or M3U."
        });
      } else {
        toast({
          title: "Feed Parsed",
          description: `Loaded ${channels.length} live streams from source.`
        });
      }

      setPreviewChannels(channels.map((c, i) => ({ ...c, previewId: i })));
    } catch (err: any) {
      toast({ variant: "destructive", title: "Fetch Failed", description: err.message });
      setIsViewOpen(false);
    } finally {
      setIsPreviewLoading(false);
    }
  };

  const handleParseRawContent = () => {
    if (!rawContent.trim()) {
      toast({ variant: "destructive", title: "Content Required", description: "Paste JSON or M3U text." });
      return;
    }

    try {
      const channels = parsePlaylistContent(rawContent);
      if (channels.length === 0) {
        toast({ variant: "destructive", title: "Parse Error", description: "No channels detected in pasted content." });
        return;
      }

      const tempPlaylist: Playlist = {
        id: "raw-import",
        name: name.trim() || "Direct Import Feed",
        url: "direct-paste",
        categoryId: targetCategoryId || (categories[0]?.id || ""),
        channelCount: channels.length,
        syncStrategy: 'IMPORT',
        defaultPlayer: defaultPlayer || 'shaka',
        createdAt: null,
        lastSynced: null
      };

      setSelectedPlaylist(tempPlaylist);
      setTargetCategoryId(categories[0]?.id || "");
      setPreviewChannels(channels.map((c, i) => ({ ...c, previewId: i })));
      setSelectedPreviewIds([]);
      setGroupFilter("ALL");
      setDisplayCount(90);
      setIsRawPasteOpen(false);
      setIsViewOpen(true);

      toast({
        title: "Pasted Feed Parsed",
        description: `Successfully loaded ${channels.length} channels ready to import.`
      });
    } catch (err: any) {
      toast({ variant: "destructive", title: "Parsing Failed", description: err.message });
    }
  };

  const handleImportSelected = async () => {
    if (!selectedPlaylist || selectedPreviewIds.length === 0 || !targetCategoryId) {
      toast({ variant: "destructive", title: "Action Required", description: "Please select a category and channels." });
      return;
    }
    
    setIsSyncing(selectedPlaylist.id);
    const selectedData = previewChannels.filter(c => selectedPreviewIds.includes(c.previewId));
    const targetCat = categories.find(c => c.id === targetCategoryId);

    try {
      // Ensure user is authenticated for Firestore rules
      if (!auth.currentUser) {
        try {
          await signInAnonymously(auth);
        } catch (authErr) {
          console.warn("Auto-authentication check failed:", authErr);
        }
      }

      if (selectedPlaylist.syncStrategy === 'IMPORT') {
        const allChannelsSnap = await getDocs(collection(db, "channels"));
        let maxNum = allChannelsSnap.docs.reduce((max, d) => Math.max(max, (d.data() as Channel).channelNumber || 0), 0);

        const chunkSize = 400;
        for (let i = 0; i < selectedData.length; i += chunkSize) {
          const batch = writeBatch(db);
          const chunk = selectedData.slice(i, i + chunkSize);

          chunk.forEach((item) => {
            maxNum++;
            const channelRef = doc(collection(db, "channels"));
            const isDash = item.type === 'dash' || (item.mimeType && item.mimeType.includes('dash')) || (item.url || "").includes('.mpd');
            const isTs = item.type === 'ts' || (item.mimeType && item.mimeType.includes('mp2t')) || /\.ts(\?|$|\|)/i.test(item.url || "");
            
            const cleanSource: ChannelSource = {
              name: "Server 1",
              url: (item.url || "").trim(),
              type: isDash ? 'dash' : (isTs ? 'ts' : (item.type || 'hls')),
              mimeType: item.mimeType || (isDash ? 'application/dash+xml' : (isTs ? 'video/mp2t' : 'application/x-mpegURL')),
              watermarkEnabled: false
            };

            if (item.user_agent && typeof item.user_agent === 'string' && item.user_agent.trim()) {
              cleanSource.userAgent = item.user_agent.trim();
            }
            if (item.referrer && typeof item.referrer === 'string' && item.referrer.trim()) {
              cleanSource.referrer = item.referrer.trim();
            }
            if (item.headers && typeof item.headers === 'object') {
              const cleanedHeaders: Record<string, string> = {};
              Object.entries(item.headers).forEach(([k, v]) => {
                if (k && v && typeof v === 'string' && v.trim()) {
                  cleanedHeaders[k.trim()] = v.trim();
                }
              });
              if (Object.keys(cleanedHeaders).length > 0) {
                cleanSource.headers = cleanedHeaders;
              }
            }
            if (item.drm) {
              const cleanDrm: any = {
                licenseType: item.drm.licenseType || 'clearkey'
              };
              if (item.drm.kid && typeof item.drm.kid === 'string' && item.drm.kid.trim()) {
                cleanDrm.kid = item.drm.kid.trim();
              }
              if (item.drm.key && typeof item.drm.key === 'string' && item.drm.key.trim()) {
                cleanDrm.key = item.drm.key.trim();
              }
              if (item.drm.licenseUrl && typeof item.drm.licenseUrl === 'string' && item.drm.licenseUrl.trim()) {
                cleanDrm.licenseUrl = item.drm.licenseUrl.trim();
              }
              cleanSource.drm = cleanDrm;
            }

            const cleanName = item.name ? item.name.trim() : `Channel ${maxNum}`;
            const channelDocData: any = cleanForFirestore({
              name: cleanName,
              logoUrl: item.logo || "",
              img: item.logo || "",
              categoryId: targetCategoryId || "",
              category: targetCat?.name || "General",
              channelNumber: maxNum,
              number: maxNum,
              description: `Via ${selectedPlaylist.name || "Source"}`,
              player: selectedPlaylist.defaultPlayer || "shaka",
              watermarkEnabled: false,
              sources: [cleanSource],
              playlistId: selectedPlaylist.id,
              createdAt: serverTimestamp()
            });

            batch.set(channelRef, channelDocData);
          });

          if (selectedPlaylist.id !== "raw-import" && i + chunkSize >= selectedData.length) {
            batch.update(doc(db, "playlists", selectedPlaylist.id), cleanForFirestore({
              lastSynced: serverTimestamp(),
              channelCount: (selectedPlaylist.channelCount || 0) + selectedData.length
            }));
          }
          await batch.commit();
        }
      } else {
        const existingExternal = (selectedPlaylist as any).externalChannels || [];
        const newExternal: ExternalChannel[] = selectedData.map((c, idx) => {
          const safeId = (c.tvgId || c.name.toLowerCase().replace(/[^a-z0-9]/g, '') || String(idx + 1)).slice(0, 24);
          const ext: any = {
            id: `ext:${selectedPlaylist.id}:${safeId}:${idx}`,
            name: c.name || "Unknown Channel",
            url: c.url || "",
            logo: c.logo || "",
            group: c.group || "General",
            playlistId: selectedPlaylist.id || "",
            playlistName: selectedPlaylist.name || "Playlist",
            targetCategoryId: targetCategoryId || "",
            targetCategoryName: targetCat?.name || "Uncategorized",
            watermarkEnabled: false,
            assignedAt: new Date().toISOString()
          };
          if (c.headers && typeof c.headers === 'object') {
            const h: Record<string, string> = {};
            Object.entries(c.headers).forEach(([k, v]) => {
              if (k && v && typeof v === 'string' && v.trim()) h[k.trim()] = v.trim();
            });
            if (Object.keys(h).length > 0) ext.headers = h;
          }
          if (c.user_agent && typeof c.user_agent === 'string' && c.user_agent.trim()) {
            ext.userAgent = c.user_agent.trim();
          }
          if (c.referrer && typeof c.referrer === 'string' && c.referrer.trim()) {
            ext.referrer = c.referrer.trim();
          }
          if (c.drm) {
            const d: any = { licenseType: c.drm.licenseType || 'clearkey' };
            if (c.drm.kid && typeof c.drm.kid === 'string' && c.drm.kid.trim()) d.kid = c.drm.kid.trim();
            if (c.drm.key && typeof c.drm.key === 'string' && c.drm.key.trim()) d.key = c.drm.key.trim();
            if (c.drm.licenseUrl && typeof c.drm.licenseUrl === 'string' && c.drm.licenseUrl.trim()) d.licenseUrl = c.drm.licenseUrl.trim();
            ext.drm = d;
          }
          return cleanForFirestore(ext);
        });

        const merged = [...existingExternal.map((item: any) => cleanForFirestore(item))];
        newExternal.forEach(item => {
          if (!merged.find(m => m.url === item.url)) merged.push(item);
        });

        const updatePayload = cleanForFirestore({
          externalChannels: merged,
          channelCount: merged.length,
          lastSynced: serverTimestamp()
        });

        await updateDoc(doc(db, "playlists", selectedPlaylist.id), updatePayload);
      }

      toast({ 
        title: "Import Successful", 
        description: `Successfully added ${selectedData.length} channels to "${targetCat?.name}"` 
      });
      setIsViewOpen(false);
    } catch (err: any) {
      toast({ variant: "destructive", title: "Import Error", description: err.message });
    } finally {
      setIsSyncing(null);
    }
  };

  const handleRemoveSource = async (playlist: Playlist) => {
    try {
      const batch = writeBatch(db);
      
      const channelsSnap = await getDocs(query(collection(db, "channels"), where("playlistId", "==", playlist.id)));
      const deletedIdsSet = new Set(channelsSnap.docs.map(d => d.id));
      
      channelsSnap.docs.forEach(d => batch.delete(d.ref));
      batch.delete(doc(db, "playlists", playlist.id));
      
      const packagesSnap = await getDocs(collection(db, "packages"));
      const externalPrefix = `ext:${playlist.id}:`;
      
      packagesSnap.docs.forEach(pkgDoc => {
        const pkgData = pkgDoc.data();
        const currentIds = pkgData.channelIds || [];
        
        const updatedIds = currentIds.filter((id: string) => {
          if (deletedIdsSet.has(id)) return false;
          if (id.startsWith(externalPrefix)) return false;
          return true;
        });

        if (updatedIds.length !== currentIds.length) {
          batch.update(pkgDoc.ref, { channelIds: updatedIds });
        }
      });

      await batch.commit();
      toast({ title: "Source & Content Removed", description: "Cleaned up all associated items." });
    } catch (err) {
      toast({ title: "Cleanup Error", variant: "destructive" });
    }
  };

  const handleRemoveImportedChannel = async (channelId: string) => {
    try {
      const batch = writeBatch(db);
      batch.delete(doc(db, "channels", channelId));
      
      const packagesSnap = await getDocs(collection(db, "packages"));
      packagesSnap.docs.forEach(pkgDoc => {
        const pkgData = pkgDoc.data();
        const updatedIds = (pkgData.channelIds || []).filter((id: string) => id !== channelId);
        if (updatedIds.length !== pkgData.channelIds?.length) {
          batch.update(pkgDoc.ref, cleanForFirestore({ channelIds: updatedIds }));
        }
      });

      if (selectedPlaylist) {
        batch.update(doc(db, "playlists", selectedPlaylist.id), cleanForFirestore({
          channelCount: Math.max(0, (selectedPlaylist.channelCount || 0) - 1)
        }));
      }

      await batch.commit();
      toast({ title: "Channel Removed", description: "Deleted channel from database." });
    } catch (err) {
      toast({ title: "Delete Failed", variant: "destructive" });
    }
  };

  const handleToggleImportedWatermark = async (channel: Channel, nextEnabled: boolean) => {
    try {
      const updatedSources = (channel.sources || []).map((s) => ({
        ...s,
        watermarkEnabled: nextEnabled,
      }));
      await updateDoc(doc(db, "channels", channel.id), {
        watermarkEnabled: nextEnabled,
        ...(updatedSources.length > 0 ? { sources: updatedSources } : {}),
      });
      toast({
        title: nextEnabled ? "Watermark ON" : "Watermark OFF",
        description: `${channel.name} watermark saved to Firebase.`,
      });
    } catch {
      toast({ variant: "destructive", title: "Update Failed", description: "Could not update watermark." });
    }
  };

  const handleToggleExternalWatermark = async (playlistId: string, channelUrl: string, nextEnabled: boolean) => {
    const playlist = playlists.find(p => p.id === playlistId);
    if (!playlist || !(playlist as any).externalChannels) return;
    const updated = (playlist as any).externalChannels.map((c: ExternalChannel) =>
      c.url === channelUrl ? cleanForFirestore({ ...c, watermarkEnabled: nextEnabled }) : cleanForFirestore(c)
    );
    try {
      await updateDoc(doc(db, "playlists", playlistId), { externalChannels: updated });
      if (selectedPlaylist?.id === playlistId) {
        setSelectedPlaylist({ ...selectedPlaylist, externalChannels: updated } as Playlist);
      }
      toast({
        title: nextEnabled ? "Watermark ON" : "Watermark OFF",
        description: "External channel watermark saved to Firebase.",
      });
    } catch {
      toast({ variant: "destructive", title: "Update Failed", description: "Could not update watermark." });
    }
  };

  const handleRemoveExternalChannel = async (playlistId: string, url: string) => {
    const playlist = playlists.find(p => p.id === playlistId);
    if (!playlist || !(playlist as any).externalChannels) return;

    const channelToRemove = (playlist as any).externalChannels.find((c: any) => c.url === url);
    const updated = (playlist as any).externalChannels.filter((c: any) => c.url !== url);
    
    const batch = writeBatch(db);
    batch.update(doc(db, "playlists", playlistId), cleanForFirestore({
      externalChannels: updated.map((item: any) => cleanForFirestore(item)),
      channelCount: updated.length
    }));

    if (channelToRemove) {
      const packagesSnap = await getDocs(collection(db, "packages"));
      packagesSnap.docs.forEach(pkgDoc => {
        const pkgData = pkgDoc.data();
        const updatedIds = (pkgData.channelIds || []).filter((id: string) => id !== channelToRemove.id);
        if (updatedIds.length !== pkgData.channelIds?.length) {
          batch.update(pkgDoc.ref, cleanForFirestore({ channelIds: updatedIds }));
        }
      });
    }

    await batch.commit();
    if (selectedPlaylist?.id === playlistId) {
      setSelectedPlaylist({ ...playlist, externalChannels: updated } as any);
    }
    toast({ title: "Removed from list" });
  };

  const handleAddPlaylist = async () => {
    if (!name.trim() || !url.trim()) return;
    try {
      await addDoc(collection(db, "playlists"), cleanForFirestore({
        name: name.trim(),
        url: url.trim(),
        categoryId: "",
        channelCount: 0,
        syncStrategy: syncStrategy || 'IMPORT',
        defaultPlayer: defaultPlayer || 'shaka',
        createdAt: serverTimestamp(),
        lastSynced: null,
        externalChannels: []
      }));
      setIsAddOpen(false);
      setName(""); setUrl(""); setSyncStrategy('IMPORT'); setDefaultPlayer("shaka");
      toast({ title: "Source Registered", description: "Click 'Select Channels' to import streams." });
    } catch (err) {
      toast({ title: "Registration Error", variant: "destructive" });
    }
  };

  const handleUpdatePlaylist = async () => {
    if (!selectedPlaylist || !name.trim() || !url.trim()) return;
    try {
      await updateDoc(doc(db, "playlists", selectedPlaylist.id), cleanForFirestore({
        name: name.trim(),
        url: url.trim(),
        syncStrategy: syncStrategy || 'IMPORT',
        defaultPlayer: defaultPlayer || 'shaka'
      }));
      setIsEditOpen(false);
      setSelectedPlaylist(null);
      toast({ title: "Playlist Updated" });
    } catch (err) {
      toast({ title: "Update Failed", variant: "destructive" });
    }
  };

  // Distinct groups in the preview
  const availableGroups = useMemo(() => {
    const set = new Set<string>();
    previewChannels.forEach(c => {
      if (c.group && c.group.trim()) set.add(c.group.trim());
    });
    return Array.from(set).sort();
  }, [previewChannels]);

  const filteredPreview = useMemo(() => {
    return previewChannels.filter(c => {
      const matchesSearch = previewSearch === "" || 
        c.name.toLowerCase().includes(previewSearch.toLowerCase()) ||
        (c.group && c.group.toLowerCase().includes(previewSearch.toLowerCase()));
      
      const matchesGroup = groupFilter === "ALL" || c.group?.toLowerCase() === groupFilter.toLowerCase();

      return matchesSearch && matchesGroup;
    });
  }, [previewChannels, previewSearch, groupFilter]);

  const displayedPreview = useMemo(() => {
    return filteredPreview.slice(0, displayCount);
  }, [filteredPreview, displayCount]);

  const togglePreviewSelection = (id: number) => {
    setSelectedPreviewIds(prev => prev.includes(id) ? prev.filter(i => i !== id) : [...prev, id]);
  };

  const selectAllFiltered = () => {
    const allFilteredIds = filteredPreview.map(c => c.previewId);
    if (allFilteredIds.every(id => selectedPreviewIds.includes(id))) {
      setSelectedPreviewIds(prev => prev.filter(id => !allFilteredIds.includes(id)));
    } else {
      setSelectedPreviewIds(prev => Array.from(new Set([...prev, ...allFilteredIds])));
    }
  };

  if (isAuthLoading) {
    return <Shell><div className="flex items-center justify-center h-[60vh]"><Loader2 className="animate-spin text-primary" /></div></Shell>;
  }

  if (currentUser?.role !== 'SUPER_ADMIN') {
    return <Shell><div className="flex items-center justify-center h-[60vh] font-bold uppercase tracking-widest text-destructive">Access Denied</div></Shell>;
  }

  return (
    <Shell>
      <div className="space-y-6 animate-grow">
        <div className="flex flex-col sm:flex-row justify-between sm:items-center gap-4">
          <div className="space-y-1">
            <h2 className="text-sm font-bold uppercase tracking-widest text-muted-foreground">Playlist & Feed Sources</h2>
            <p className="text-xs text-muted-foreground">
              Automatic JSON array & M3U8 feed support with ClearKey DRM, tokens & Akamai cookies.
            </p>
          </div>
          <div className="flex gap-2">
            <Button 
              variant="outline"
              onClick={() => {
                setRawContent("");
                setName("");
                setIsRawPasteOpen(true);
              }}
              className="gap-2 border-primary/30 text-primary hover:bg-primary/10"
            >
              <FileCode2 className="w-4 h-4" /> Paste JSON / M3U
            </Button>
            <Button 
              onClick={() => { 
                setIsAddOpen(true); 
                setName(""); 
                setUrl(""); 
                setSyncStrategy('IMPORT'); 
                setDefaultPlayer('shaka'); 
              }} 
              className="gap-2 shadow-lg shadow-primary/20"
            >
              <Plus className="w-4 h-4" /> New Playlist URL
            </Button>
          </div>
        </div>

        {/* Source Cards */}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {playlists.map((playlist) => (
            <Card key={playlist.id} className="border-border/40 bg-card/50 overflow-hidden hover:border-primary/30 transition-all">
              <CardHeader className="pb-3 border-b border-border/40 bg-secondary/10">
                <div className="flex justify-between items-start">
                  <div className="flex items-center gap-3">
                    <div className="p-2.5 bg-primary/10 rounded-xl"><PlaySquare className="w-5 h-5 text-primary" /></div>
                    <div className="min-w-0">
                      <CardTitle className="text-base font-bold truncate">{playlist.name}</CardTitle>
                      <div className="flex items-center gap-2 mt-1">
                        <span className={cn(
                          "text-[9px] px-1.5 py-0.5 rounded font-bold uppercase flex items-center gap-1",
                          playlist.syncStrategy === 'IMPORT' ? "bg-amber-500/20 text-amber-500" : "bg-emerald-500/20 text-emerald-500"
                        )}>
                          {playlist.syncStrategy === 'IMPORT' ? <Database className="w-2 h-2" /> : <Globe className="w-2 h-2" />}
                          {playlist.syncStrategy || "IMPORT"}
                        </span>
                        <span className="text-[9px] bg-secondary/60 text-muted-foreground px-1.5 py-0.5 rounded font-mono truncate max-w-[130px]">
                          {playlist.url.replace(/^https?:\/\//, '')}
                        </span>
                      </div>
                    </div>
                  </div>
                  <div className="flex gap-1 flex-shrink-0">
                    <Button variant="ghost" size="icon" onClick={() => { 
                      setSelectedPlaylist(playlist); 
                      setName(playlist.name); 
                      setUrl(playlist.url); 
                      setSyncStrategy(playlist.syncStrategy || 'IMPORT');
                      setDefaultPlayer(playlist.defaultPlayer || 'shaka');
                      setIsEditOpen(true); 
                    }}>
                      <Edit2 className="w-4 h-4" />
                    </Button>
                    <Button variant="ghost" size="icon" className="hover:text-destructive" onClick={() => handleRemoveSource(playlist)}>
                      <Trash2 className="w-4 h-4" />
                    </Button>
                  </div>
                </div>
              </CardHeader>
              <CardContent className="p-5 space-y-4">
                <div className="grid grid-cols-2 gap-3">
                  <div className="p-3 bg-secondary/40 rounded-xl border border-border/40">
                    <p className="text-[10px] font-bold uppercase text-muted-foreground mb-1">Channels</p>
                    <p className="text-2xl font-bold tracking-tight">{playlist.channelCount || 0}</p>
                  </div>
                  <div className="p-3 bg-secondary/40 rounded-xl border border-border/40">
                    <p className="text-[10px] font-bold uppercase text-muted-foreground mb-1">Last Synced</p>
                    <p className="text-[10px] font-bold mt-2 truncate">
                      {playlist.lastSynced ? new Date(playlist.lastSynced.seconds * 1000).toLocaleDateString() : "Pending"}
                    </p>
                  </div>
                </div>
                
                <div className="flex flex-col gap-2">
                  <Button 
                    variant="outline" 
                    className="w-full gap-2 border-primary/30 hover:bg-primary/5 text-primary font-semibold" 
                    onClick={() => handlePreview(playlist)}
                  >
                    <Search className="w-4 h-4" /> Fetch & Select Channels
                  </Button>
                  <Button 
                    variant="outline" 
                    className={cn(
                      "w-full gap-2 border-border/40 hover:bg-secondary/20",
                      playlist.syncStrategy === 'EXTERNAL' ? "border-emerald-500/20 hover:bg-emerald-500/5" : ""
                    )}
                    onClick={() => { 
                      setSelectedPlaylist(playlist); 
                      if (playlist.syncStrategy === 'EXTERNAL') setIsSelectedViewOpen(true);
                      else setIsImportedViewOpen(true);
                    }}
                  >
                    {playlist.syncStrategy === 'EXTERNAL' ? <Layers className="w-4 h-4" /> : <Settings2 className="w-4 h-4" />}
                    Manage Content
                  </Button>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>

        {/* CHANNEL SELECTION & PREVIEW MODAL */}
        <Dialog open={isViewOpen} onOpenChange={setIsViewOpen}>
          <DialogContent className="sm:max-w-5xl max-h-[92vh] overflow-hidden flex flex-col p-0">
            <DialogHeader className="p-6 pb-2 border-b">
              <div className="flex items-center justify-between">
                <div>
                  <DialogTitle className="flex items-center gap-2 text-lg">
                    <ListFilter className="w-5 h-5 text-primary" />
                    Source Stream Picker: {selectedPlaylist?.name}
                  </DialogTitle>
                  <DialogDescription className="text-xs">
                    Auto-parsed JSON / M3U channels with ClearKey DRM & tokens. Choose streams to {selectedPlaylist?.syncStrategy === 'IMPORT' ? 'import to database' : 'track in playlist'}.
                  </DialogDescription>
                </div>
                <div className="text-right">
                  <span className="text-xs font-mono bg-primary/10 text-primary font-bold px-2 py-1 rounded">
                    Total: {previewChannels.length} Streams
                  </span>
                </div>
              </div>
            </DialogHeader>

            {/* Filter Bar */}
            <div className="px-6 py-3 space-y-3 bg-secondary/10 border-b border-border/30">
              <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-center">
                <div className="md:col-span-5 relative">
                  <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
                  <Input 
                    placeholder="Search channel name or group..." 
                    value={previewSearch} 
                    onChange={(e) => {
                      setPreviewSearch(e.target.value);
                      setDisplayCount(90);
                    }} 
                    className="pl-10 h-9 text-xs"
                  />
                </div>

                <div className="md:col-span-3">
                  <Select 
                    value={groupFilter} 
                    onValueChange={(val) => {
                      setGroupFilter(val);
                      setDisplayCount(90);
                    }}
                  >
                    <SelectTrigger className="h-9 text-xs"><SelectValue placeholder="All Categories" /></SelectTrigger>
                    <SelectContent className="max-h-64">
                      <SelectItem value="ALL">All Categories ({previewChannels.length})</SelectItem>
                      {availableGroups.map(grp => (
                        <SelectItem key={grp} value={grp}>{grp}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <div className="md:col-span-3">
                  <Select value={targetCategoryId} onValueChange={setTargetCategoryId}>
                    <SelectTrigger className="h-9 text-xs"><SelectValue placeholder="Target Category" /></SelectTrigger>
                    <SelectContent>
                      {categories.map(cat => (
                        <SelectItem key={cat.id} value={cat.id}>{cat.name}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <div className="md:col-span-1 flex justify-end">
                  <Button 
                    variant="outline" 
                    size="sm"
                    onClick={selectAllFiltered}
                    className="h-9 gap-1 text-xs"
                    title={selectedPreviewIds.length === filteredPreview.length && filteredPreview.length > 0 ? "Deselect All Filtered" : "Select All Filtered"}
                  >
                    <CheckCircle2 className={cn("w-4 h-4", selectedPreviewIds.length === filteredPreview.length && filteredPreview.length > 0 ? "text-primary" : "text-muted-foreground")} />
                  </Button>
                </div>
              </div>
            </div>

            {/* Channels Grid */}
            <div className="flex-1 overflow-auto p-6 bg-secondary/5">
              {isPreviewLoading ? (
                <div className="flex flex-col items-center justify-center py-24 gap-3">
                  <Loader2 className="w-10 h-10 animate-spin text-primary" />
                  <p className="text-xs font-bold uppercase tracking-widest text-muted-foreground">Fetching & Parsing Stream Feed...</p>
                  <p className="text-[11px] text-muted-foreground">Connecting to remote source and decoding tokenized streams</p>
                </div>
              ) : filteredPreview.length === 0 ? (
                <div className="text-center py-20 text-muted-foreground font-bold opacity-60">
                  No source channels found matching filter
                </div>
              ) : (
                <div className="space-y-4">
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                    {displayedPreview.map((ch) => {
                      const isSelected = selectedPreviewIds.includes(ch.previewId);
                      return (
                        <div 
                          key={ch.previewId}
                          onClick={() => togglePreviewSelection(ch.previewId)}
                          className={cn(
                            "p-3 rounded-lg border transition-all cursor-pointer flex gap-3 items-center relative",
                            isSelected 
                              ? "bg-primary/5 border-primary shadow-sm ring-1 ring-primary/20" 
                              : "border-border/40 bg-card hover:border-primary/40"
                          )}
                        >
                          <div className="w-11 h-11 bg-black/30 rounded-md flex-shrink-0 flex items-center justify-center overflow-hidden border border-border/30">
                            {ch.logo ? (
                              <img src={ch.logo} alt="" referrerPolicy="no-referrer" className="w-full h-full object-contain p-0.5" />
                            ) : (
                              <Tv className="w-5 h-5 text-muted-foreground/30" />
                            )}
                          </div>
                          <div className="min-w-0 flex-1 pr-6">
                            <p className="text-xs font-bold truncate text-foreground">{ch.name}</p>
                            <div className="flex items-center gap-1.5 mt-1 flex-wrap">
                              <span className="text-[9px] text-muted-foreground truncate uppercase font-semibold bg-secondary/80 px-1 py-0.2 rounded">
                                {ch.group || "General"}
                              </span>
                              {ch.drm && (
                                <span className="text-[8px] bg-emerald-500/15 text-emerald-400 font-bold px-1 rounded flex items-center gap-0.5">
                                  <KeyRound className="w-2.5 h-2.5" /> ClearKey
                                </span>
                              )}
                              {ch.headers?.Cookie && (
                                <span className="text-[8px] bg-sky-500/15 text-sky-400 font-bold px-1 rounded flex items-center gap-0.5">
                                  <ShieldCheck className="w-2.5 h-2.5" /> Cookie
                                </span>
                              )}
                              <span className="text-[8px] bg-secondary text-muted-foreground font-mono px-1 rounded">
                                {ch.type === 'dash' || ch.url.includes('.mpd') ? 'DASH' : 'HLS'}
                              </span>
                            </div>
                          </div>
                          {isSelected && (
                            <div className="absolute top-2 right-2">
                              <CheckCircle2 className="w-4 h-4 text-primary fill-primary/20" />
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>

                  {displayedPreview.length < filteredPreview.length && (
                    <div className="text-center pt-2 pb-4">
                      <Button 
                        variant="outline" 
                        size="sm"
                        onClick={() => setDisplayCount(prev => prev + 90)}
                        className="text-xs gap-1 border-primary/30"
                      >
                        Show More Streams ({displayedPreview.length} of {filteredPreview.length})
                      </Button>
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Modal Footer */}
            <DialogFooter className="p-4 bg-card border-t border-border/40 flex flex-row items-center justify-between gap-4">
              <div className="flex items-center gap-3">
                <span className="text-xs font-bold uppercase text-primary">
                  {selectedPreviewIds.length} Selected
                </span>
                <span className="text-[11px] text-muted-foreground">
                  (Showing {displayedPreview.length} of {filteredPreview.length})
                </span>
              </div>
              <div className="flex gap-2">
                <Button variant="ghost" size="sm" onClick={() => setIsViewOpen(false)}>Cancel</Button>
                <Button 
                  disabled={selectedPreviewIds.length === 0 || isSyncing === selectedPlaylist?.id}
                  onClick={handleImportSelected}
                  className="gap-2 min-w-[140px]"
                >
                  {isSyncing === selectedPlaylist?.id ? <Loader2 className="w-4 h-4 animate-spin" /> : <Download className="w-4 h-4" />}
                  Confirm Import ({selectedPreviewIds.length})
                </Button>
              </div>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        {/* DIRECT PASTE / RAW IMPORT MODAL */}
        <Dialog open={isRawPasteOpen} onOpenChange={setIsRawPasteOpen}>
          <DialogContent className="sm:max-w-2xl">
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2">
                <FileCode2 className="w-5 h-5 text-primary" />
                Direct Import: Paste JSON or M3U Content
              </DialogTitle>
              <DialogDescription>
                Paste JSON channels array (e.g. from JioTV/Cloudflare Workers) or raw M3U text with ClearKey & cookies.
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-4 py-3">
              <div className="space-y-1.5">
                <label className="text-xs font-bold uppercase text-muted-foreground">Source Label / Name</label>
                <Input 
                  value={name} 
                  onChange={(e) => setName(e.target.value)} 
                  placeholder="e.g. JioTV Live Worker" 
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-bold uppercase text-muted-foreground">Raw Content (JSON Array or #EXTM3U)</label>
                <Textarea 
                  value={rawContent} 
                  onChange={(e) => setRawContent(e.target.value)} 
                  placeholder='[ { "id": "1132", "key": "...", "url": "https://.../index.mpd", "keyId": "...", "name": "Star Plus HD", "cookie": "hdnea=..." } ]'
                  rows={9}
                  className="font-mono text-xs"
                />
              </div>
            </div>
            <DialogFooter>
              <Button variant="ghost" onClick={() => setIsRawPasteOpen(false)}>Cancel</Button>
              <Button onClick={handleParseRawContent} className="gap-2">
                <FileCode2 className="w-4 h-4" /> Parse &amp; select channels
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        {/* MANAGER FOR EXTERNAL / DIRECT CHANNELS */}
        <Dialog open={isSelectedViewOpen} onOpenChange={setIsSelectedViewOpen}>
          <DialogContent className="sm:max-w-2xl max-h-[80vh] overflow-hidden flex flex-col p-0">
            <DialogHeader className="p-6 border-b">
              <DialogTitle className="flex items-center gap-2">
                <Layers className="w-5 h-5 text-emerald-500" />
                Tracked Channels: {selectedPlaylist?.name}
              </DialogTitle>
              <DialogDescription>Remove individual channels from this direct-link playlist.</DialogDescription>
            </DialogHeader>
            <div className="flex-1 overflow-auto px-6 bg-secondary/5">
              {!selectedPlaylist || !(selectedPlaylist as any).externalChannels || (selectedPlaylist as any).externalChannels.length === 0 ? (
                <div className="text-center py-20 text-muted-foreground uppercase text-[10px] font-bold tracking-widest opacity-50">No channels tracked</div>
              ) : (
                <div className="divide-y divide-border/40">
                  {(selectedPlaylist as any).externalChannels.map((ch: ExternalChannel, idx: number) => (
                    <div key={idx} className="py-4 flex items-center justify-between group">
                      <div className="flex gap-4 items-center">
                        <div className="w-8 h-8 bg-black/20 rounded overflow-hidden flex-shrink-0 flex items-center justify-center border border-border/40">
                          {ch.logo ? <img src={ch.logo} alt="" referrerPolicy="no-referrer" className="w-full h-full object-contain" /> : <Tv className="w-4 h-4 text-muted-foreground/20" />}
                        </div>
                        <div>
                          <p className="text-sm font-bold">{ch.name}</p>
                          <div className="flex items-center gap-2">
                             <span className="text-[9px] bg-primary/10 text-primary px-1.5 py-0.5 rounded font-bold uppercase">{ch.targetCategoryName || "General"}</span>
                             <span className="text-[9px] text-muted-foreground font-mono">ID: {ch.id}</span>
                          </div>
                        </div>
                      </div>
                      <div className="flex items-center gap-3">
                        <div className="flex items-center gap-1.5 rounded-md border border-border/50 px-2 py-1 bg-card">
                          <Stamp className={cn("w-3 h-3", ch.watermarkEnabled ? "text-emerald-500" : "text-muted-foreground")} />
                          <span className="text-[10px] font-bold uppercase text-muted-foreground">
                            {ch.watermarkEnabled ? "WM ON" : "OFF"}
                          </span>
                          <Switch
                            checked={Boolean(ch.watermarkEnabled)}
                            onCheckedChange={(checked) => handleToggleExternalWatermark(selectedPlaylist.id, ch.url, checked)}
                            aria-label={`Toggle watermark for ${ch.name}`}
                          />
                        </div>
                        <Button variant="ghost" size="icon" className="h-8 w-8 text-muted-foreground hover:text-destructive" onClick={() => handleRemoveExternalChannel(selectedPlaylist.id, ch.url)}>
                          <Trash2 className="w-4 h-4" />
                        </Button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
            <DialogFooter className="p-4 border-t"><Button onClick={() => setIsSelectedViewOpen(false)}>Close List</Button></DialogFooter>
          </DialogContent>
        </Dialog>

        {/* MANAGER FOR IMPORTED DATABASE CHANNELS */}
        <Dialog open={isImportedManagerOpen} onOpenChange={setIsImportedViewOpen}>
          <DialogContent className="sm:max-w-2xl max-h-[80vh] overflow-hidden flex flex-col p-0">
            <DialogHeader className="p-6 border-b">
              <DialogTitle className="flex items-center gap-2">
                <Settings2 className="w-5 h-5 text-primary" />
                Source Content Manager: {selectedPlaylist?.name}
              </DialogTitle>
              <DialogDescription>View and remove individual imported channels from your database.</DialogDescription>
            </DialogHeader>
            <div className="flex-1 overflow-auto px-6 bg-secondary/5">
              {managedChannels.length === 0 ? (
                <div className="text-center py-20 text-muted-foreground uppercase text-[10px] font-bold tracking-widest opacity-50">No database items found for this source</div>
              ) : (
                <div className="divide-y divide-border/40">
                  {managedChannels.map((ch) => (
                    <div key={ch.id} className="py-4 flex items-center justify-between group">
                      <div className="flex gap-4 items-center">
                        <div className="w-10 h-10 bg-black/20 rounded overflow-hidden flex-shrink-0 flex items-center justify-center border border-border/40">
                          {ch.logoUrl || ch.img ? <img src={ch.logoUrl || ch.img} alt="" referrerPolicy="no-referrer" className="w-full h-full object-contain" /> : <Tv className="w-5 h-5 text-muted-foreground/20" />}
                        </div>
                        <div>
                          <p className="text-sm font-bold">{ch.name.split(' - ')[0]}</p>
                          <div className="flex items-center gap-2">
                             <span className="text-[9px] bg-primary/10 text-primary px-1.5 py-0.5 rounded font-bold uppercase">{ch.category || "General"}</span>
                             <span className="text-[9px] text-muted-foreground font-mono">CH: {ch.channelNumber || ch.number || "-"}</span>
                          </div>
                        </div>
                      </div>
                      <div className="flex items-center gap-3">
                        <div className="flex items-center gap-1.5 rounded-md border border-border/50 px-2 py-1 bg-card">
                          <Stamp className={cn("w-3 h-3", ch.watermarkEnabled ? "text-emerald-500" : "text-muted-foreground")} />
                          <span className="text-[10px] font-bold uppercase text-muted-foreground">
                            {ch.watermarkEnabled ? "WM ON" : "OFF"}
                          </span>
                          <Switch
                            checked={Boolean(ch.watermarkEnabled)}
                            onCheckedChange={(checked) => handleToggleImportedWatermark(ch, checked)}
                            aria-label={`Toggle watermark for ${ch.name}`}
                          />
                        </div>
                        <Button variant="ghost" size="icon" className="h-8 w-8 text-muted-foreground hover:text-destructive" onClick={() => handleRemoveImportedChannel(ch.id)}>
                          <Trash2 className="w-4 h-4" />
                        </Button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
            <DialogFooter className="p-4 border-t"><Button onClick={() => setIsImportedViewOpen(false)}>Finish Management</Button></DialogFooter>
          </DialogContent>
        </Dialog>

        {/* REGISTER SOURCE URL DIALOG */}
        <Dialog open={isAddOpen} onOpenChange={setIsAddOpen}>
          <DialogContent className="sm:max-w-md">
            <DialogHeader>
              <DialogTitle>Register Playlist / Worker URL</DialogTitle>
              <DialogDescription>
                Enter worker endpoint or M3U URL (e.g. https://yashuu1.streamxlive.workers.dev/).
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-4 py-4">
              <div className="space-y-2">
                <label className="text-xs font-bold uppercase text-muted-foreground">Source Name</label>
                <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. JioTV Live Worker" />
              </div>
              <div className="space-y-2">
                <label className="text-xs font-bold uppercase text-muted-foreground">Feed URL (JSON or M3U)</label>
                <Input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://yashuu1.streamxlive.workers.dev/" />
              </div>
              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-2">
                  <label className="text-xs font-bold uppercase text-muted-foreground">Sync Mode</label>
                  <Select value={syncStrategy} onValueChange={(val: any) => setSyncStrategy(val)}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="IMPORT">Import to DB</SelectItem>
                      <SelectItem value="EXTERNAL">Direct Link Only</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-2">
                  <label className="text-xs font-bold uppercase text-muted-foreground">Player</label>
                  <Select value={defaultPlayer} onValueChange={(val: any) => setDefaultPlayer(val)}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="shaka">Shaka</SelectItem>
                      <SelectItem value="vlc">VLC</SelectItem>
                      <SelectItem value="expo">Expo</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>
            </div>
            <DialogFooter>
              <Button onClick={handleAddPlaylist} className="w-full h-11">Register Source</Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        {/* EDIT SOURCE DIALOG */}
        <Dialog open={isEditOpen} onOpenChange={setIsEditOpen}>
          <DialogContent className="sm:max-w-md">
            <DialogHeader><DialogTitle>Edit Source</DialogTitle></DialogHeader>
            <div className="space-y-4 py-4">
              <div className="space-y-2"><label className="text-xs font-bold uppercase text-muted-foreground">Source Name</label><Input value={name} onChange={(e) => setName(e.target.value)} /></div>
              <div className="space-y-2"><label className="text-xs font-bold uppercase text-muted-foreground">Source URL</label><Input value={url} onChange={(e) => setUrl(e.target.value)} /></div>
              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-2">
                  <label className="text-xs font-bold uppercase text-muted-foreground">Sync Mode</label>
                  <Select value={syncStrategy} onValueChange={(val: any) => setSyncStrategy(val)}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent><SelectItem value="IMPORT">Import to DB</SelectItem><SelectItem value="EXTERNAL">Direct Link Only</SelectItem></SelectContent>
                  </Select>
                </div>
                <div className="space-y-2">
                  <label className="text-xs font-bold uppercase text-muted-foreground">Player</label>
                  <Select value={defaultPlayer} onValueChange={(val: any) => setDefaultPlayer(val)}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent><SelectItem value="shaka">Shaka</SelectItem><SelectItem value="vlc">VLC</SelectItem><SelectItem value="expo">Expo</SelectItem></SelectContent>
                  </Select>
                </div>
              </div>
            </div>
            <DialogFooter><Button onClick={handleUpdatePlaylist} className="w-full h-11">Save Changes</Button></DialogFooter>
          </DialogContent>
        </Dialog>
      </div>
    </Shell>
  );
}
