
"use client";

import { useEffect, useState, useMemo } from "react";
import { Shell } from "@/components/layout/Shell";
import { 
  Plus, Trash2, Edit2, CheckCircle2, Loader2, X, 
  Search, PlaySquare, Database, Globe, Info, Tv
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { 
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter 
} from "@/components/ui/dialog";
import { db } from "@/lib/firebase";
import { 
  collection, onSnapshot, addDoc, deleteDoc, doc, updateDoc 
} from "firebase/firestore";
import { Package, Channel, Playlist, ExternalChannel } from "@/types";
import { useToast } from "@/hooks/use-toast";
import { useAuth } from "@/hooks/use-auth";
import { cn } from "@/lib/utils";

interface DisplayChannel {
  id: string;
  name: string;
  sourceName: string;
  sourceId: string;
  isExternal: boolean;
}

export default function PackagesPage() {
  const { user: currentUser, isLoading: isAuthLoading } = useAuth();
  const [packages, setPackages] = useState<Package[]>([]);
  const [channels, setChannels] = useState<Channel[]>([]);
  const [playlists, setPlaylists] = useState<Playlist[]>([]);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingPackage, setEditingPackage] = useState<Package | null>(null);
  const [searchQuery, setSearchQuery] = useState("");

  const [name, setName] = useState("");
  const [price, setPrice] = useState(0);
  const [validity, setValidity] = useState(30);
  const [ottIncluded, setOttIncluded] = useState(false);
  const [ottPrice, setOttPrice] = useState(0);
  const [selectedChannelIds, setSelectedChannelIds] = useState<string[]>([]);

  const { toast } = useToast();
  const isSuperAdmin = currentUser?.role === 'SUPER_ADMIN';
  const canManagePackages = isSuperAdmin;

  useEffect(() => {
    if (isAuthLoading || !currentUser) return;

    const unsubPkgs = onSnapshot(collection(db, "packages"), (snap) => {
      const allPkgs = snap.docs.map(doc => ({ id: doc.id, ...doc.data() } as Package));
      if (isSuperAdmin) {
        setPackages(allPkgs);
      } else {
        // Admin / Sub-Reseller / Reseller: show packages assigned to them
        const assignedMap = currentUser.packagePricing || {};
        const assignedPkgs = allPkgs.filter(p => Object.prototype.hasOwnProperty.call(assignedMap, p.id));
        setPackages(assignedPkgs);
      }
    });

    if (!canManagePackages) {
      return () => { unsubPkgs(); };
    }

    const unsubCh = onSnapshot(collection(db, "channels"), (snap) => {
      setChannels(snap.docs.map(doc => ({ id: doc.id, ...doc.data() } as Channel)));
    });
    const unsubPlaylists = onSnapshot(collection(db, "playlists"), (snap) => {
      setPlaylists(snap.docs.map(doc => ({ id: doc.id, ...doc.data() } as Playlist)));
    });

    return () => { unsubPkgs(); unsubCh(); unsubPlaylists(); };
  }, [currentUser, isAuthLoading, canManagePackages, isSuperAdmin]);

  const allDisplayChannels = useMemo(() => {
    const list: DisplayChannel[] = [];

    // Add Standard Imported Channels (These are already formatted as "Name - Source" in database)
    channels.forEach(ch => {
      const source = playlists.find(p => p.id === ch.playlistId);
      list.push({
        id: ch.id,
        name: ch.name,
        sourceName: source?.name || "Manual Entry",
        sourceId: ch.playlistId || "MANUAL",
        isExternal: false
      });
    });

    // Add External Playlist Channels
    playlists.forEach(pl => {
      if (pl.syncStrategy === 'EXTERNAL' && pl.externalChannels) {
        pl.externalChannels.forEach((ext: ExternalChannel) => {
          list.push({
            id: ext.id,
            name: `${ext.name} - ${pl.name}`, // Force UI consistency
            sourceName: pl.name,
            sourceId: pl.id,
            isExternal: true
          });
        });
      }
    });

    return list;
  }, [channels, playlists]);

  const filteredGroups = useMemo(() => {
    const filtered = searchQuery.trim() 
      ? allDisplayChannels.filter(c => 
          c.name.toLowerCase().includes(searchQuery.toLowerCase()) || 
          c.sourceName.toLowerCase().includes(searchQuery.toLowerCase()) ||
          c.id.toLowerCase().includes(searchQuery.toLowerCase())
        )
      : allDisplayChannels;

    const groups: Record<string, { name: string, items: DisplayChannel[] }> = {};
    filtered.forEach(item => {
      if (!groups[item.sourceId]) {
        groups[item.sourceId] = { name: item.sourceName, items: [] };
      }
      groups[item.sourceId].items.push(item);
    });

    return Object.entries(groups).sort((a, b) => a[1].name.localeCompare(b[1].name));
  }, [allDisplayChannels, searchQuery]);

  const handleSave = async () => {
    if (!name || !currentUser) return;
    const data: any = { 
      name, 
      price: Number(price), 
      validityDays: Number(validity),
      ottIncluded: Boolean(ottIncluded),
      ottPrice: ottIncluded ? Number(ottPrice || 0) : 0,
      channelIds: selectedChannelIds 
    };

    if (!editingPackage) {
      data.ownerId = currentUser.id;
      data.ownerRole = currentUser.role;
      data.ownerName = currentUser.name;
    }

    try {
      if (editingPackage) {
        await updateDoc(doc(db, "packages", editingPackage.id), data);
      } else {
        await addDoc(collection(db, "packages"), data);
      }
      setIsModalOpen(false);
      resetForm();
      toast({ title: editingPackage ? "Package Updated" : "Package Created" });
    } catch (err: any) {
      toast({ title: "Save Failed", description: err.message, variant: "destructive" });
    }
  };

  const resetForm = () => {
    setName("");
    setPrice(0);
    setValidity(30);
    setOttIncluded(false);
    setOttPrice(0);
    setSelectedChannelIds([]);
    setEditingPackage(null);
    setSearchQuery("");
  };

  const editPkg = (pkg: Package) => {
    setEditingPackage(pkg); 
    setName(pkg.name); 
    setPrice(pkg.price); 
    setValidity(pkg.validityDays);
    setOttIncluded(Boolean(pkg.ottIncluded));
    setOttPrice(Number(pkg.ottPrice || 0));
    setSelectedChannelIds(pkg.channelIds || []);
    setIsModalOpen(true);
  };

  const toggleChannel = (id: string) => {
    setSelectedChannelIds(prev => prev.includes(id) ? prev.filter(i => i !== id) : [...prev, id]);
  };

  const bulkToggleSource = (sourceId: string, itemIds: string[]) => {
    const allSelected = itemIds.every(id => selectedChannelIds.includes(id));
    if (allSelected) {
      setSelectedChannelIds(prev => prev.filter(id => !itemIds.includes(id)));
    } else {
      setSelectedChannelIds(prev => Array.from(new Set([...prev, ...itemIds])));
    }
  };

  if (isAuthLoading) {
    return <Shell><div className="flex items-center justify-center h-[60vh]"><Loader2 className="animate-spin text-primary" /></div></Shell>;
  }

  if (!currentUser) {
    return <Shell><div className="flex items-center justify-center h-[60vh] font-bold uppercase tracking-widest text-destructive">Access Denied</div></Shell>;
  }

  const ottCount = packages.filter(p => p.ottIncluded).length;

  return (
    <Shell>
      <div className="space-y-6 animate-grow">
        <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3">
          <div>
            <div className="flex items-center gap-2.5 flex-wrap">
              <h2 className="text-sm font-bold uppercase tracking-widest text-muted-foreground">
                {canManagePackages
                  ? "Subscription Tiers"
                  : "Assigned Packages & OTT Plans"}
              </h2>
              {ottCount > 0 && (
                <span className="text-xs text-muted-foreground">
                  · {ottCount} include OTT
                </span>
              )}
            </div>
            {!canManagePackages && (
              <p className="text-xs text-muted-foreground mt-0.5">
                Highlighted packages include OTT. Pricing reflects your account&apos;s assigned package &amp; OTT rates.
              </p>
            )}
          </div>
          {canManagePackages && (
            <Button onClick={() => { resetForm(); setIsModalOpen(true); }} className="gap-2 shadow-lg shadow-primary/20">
              <Plus className="w-4 h-4" /> Create Custom Package
            </Button>
          )}
        </div>

        {packages.length === 0 ? (
          <div className="p-10 text-center rounded-2xl border border-dashed border-border/60 bg-card/40 text-sm text-muted-foreground">
            No packages assigned to your account yet.
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {packages.map(pkg => {
              const isOwner = canManagePackages && (pkg.ownerId === currentUser?.id || isSuperAdmin);
              const hasOtt = Boolean(pkg.ottIncluded);
              const displayPkgPrice = canManagePackages
                ? Number(pkg.price || 0)
                : Number(currentUser.packagePricing?.[pkg.id] ?? pkg.price ?? 0);
              const displayOttPrice = hasOtt
                ? canManagePackages
                  ? Number(pkg.ottPrice || 0)
                  : Number(currentUser.ottPricing?.[pkg.id] ?? pkg.ottPrice ?? 0)
                : 0;
              const totalActivationPrice = displayPkgPrice + displayOttPrice;

              return (
                <Card
                  key={pkg.id}
                  className={cn(
                    "transition-all relative overflow-hidden",
                    hasOtt
                      ? "border-primary/40 bg-card hover:border-primary/70 shadow-none"
                      : "border-border bg-card hover:border-border/80 shadow-none"
                  )}
                >
                  <CardHeader className="pb-3 border-b border-border bg-secondary/30">
                    <div className="flex justify-between items-start gap-2">
                      <div className="space-y-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <CardTitle className="text-base font-semibold">{pkg.name}</CardTitle>
                          {hasOtt ? (
                            <span className="text-xs font-medium text-primary">
                              · OTT
                            </span>
                          ) : null}
                        </div>
                        <p className="text-[10px] font-bold text-primary uppercase">{pkg.channelIds?.length || 0} Channels Included</p>
                      </div>
                      {isOwner && (
                        <div className="flex gap-1 shrink-0">
                          <Button variant="ghost" size="icon" className="h-8 w-8" onClick={() => editPkg(pkg)}><Edit2 className="w-3 h-3" /></Button>
                          <Button variant="ghost" size="icon" className="h-8 w-8 hover:text-destructive" onClick={() => deleteDoc(doc(db, "packages", pkg.id))}><Trash2 className="w-3 h-3" /></Button>
                        </div>
                      )}
                    </div>
                  </CardHeader>
                  <CardContent className="space-y-4 pt-4">
                    <div className="flex items-baseline justify-between gap-2 flex-wrap">
                      <div className="flex items-baseline gap-1">
                        <span className="text-3xl font-bold text-emerald-600 dark:text-emerald-400">
                          ${totalActivationPrice.toFixed(2)}
                        </span>
                        <span className="text-sm text-muted-foreground">/ {pkg.validityDays} days</span>
                      </div>
                      {hasOtt && (
                        <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded bg-amber-500/15 text-amber-800 dark:text-amber-300 border border-amber-500/30">
                          Total w/ OTT
                        </span>
                      )}
                    </div>

                    {hasOtt ? (
                      <div className="grid grid-cols-2 gap-2 p-2.5 rounded-xl bg-amber-500/10 border border-amber-500/30 text-xs">
                        <div>
                          <p className="text-[9px] font-bold uppercase text-muted-foreground">Package Price</p>
                          <p className="font-bold text-foreground">${displayPkgPrice.toFixed(2)}</p>
                        </div>
                        <div>
                          <p className="text-[9px] font-bold uppercase text-amber-700 dark:text-amber-300 flex items-center gap-1">
                            <Tv className="w-3 h-3" />
                            {canManagePackages ? "OTT Admin Price" : "Your OTT Price"}
                          </p>
                          <p className="font-bold text-amber-700 dark:text-amber-300">${displayOttPrice.toFixed(2)}</p>
                        </div>
                      </div>
                    ) : (
                      <div className="p-2.5 rounded-xl bg-secondary/20 border border-border/40 text-xs flex items-center justify-between">
                        <span className="text-[10px] font-bold uppercase text-muted-foreground">OTT Inclusion</span>
                        <span className="text-[10px] font-bold uppercase text-muted-foreground">No OTT Included</span>
                      </div>
                    )}

                    {canManagePackages && (
                      <div className="p-3 bg-secondary/20 rounded-xl border border-border/40">
                        <p className="text-[10px] font-bold uppercase text-muted-foreground mb-2">Current Contents</p>
                        <div className="flex flex-wrap gap-1">
                          {pkg.channelIds?.slice(0, 5).map(id => {
                            const ch = allDisplayChannels.find(c => c.id === id);
                            return (
                              <span key={id} className="text-[8px] bg-background border border-border/40 px-1.5 py-0.5 rounded text-muted-foreground font-mono">
                                {ch?.name.split(' - ')[0] || "ID: " + id.slice(0, 5)}
                              </span>
                            );
                          })}
                          {pkg.channelIds?.length > 5 && <span className="text-[9px] bg-primary/10 text-primary px-1.5 py-0.5 rounded font-bold">+{pkg.channelIds.length - 5} MORE</span>}
                        </div>
                      </div>
                    )}
                  </CardContent>
                </Card>
              );
            })}
          </div>
        )}

        <Dialog open={isModalOpen} onOpenChange={setIsModalOpen}>
          <DialogContent className="sm:max-w-4xl max-h-[90vh] flex flex-col p-0">
            <DialogHeader className="p-6 pb-0">
              <DialogTitle>{editingPackage ? "Modify Subscription Tier" : "Design New Package"}</DialogTitle>
            </DialogHeader>
            
            <div className="p-6 space-y-6 overflow-auto">
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div className="space-y-1.5">
                  <label className="text-[10px] font-bold uppercase text-muted-foreground">Package Name</label>
                  <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Premium Plan" />
                </div>
                <div className="space-y-1.5">
                  <label className="text-[10px] font-bold uppercase text-muted-foreground">Sale Price ($)</label>
                  <Input type="number" min="0" step="0.01" value={price} onChange={(e) => setPrice(Number(e.target.value))} />
                </div>
                <div className="space-y-1.5">
                  <label className="text-[10px] font-bold uppercase text-muted-foreground">Duration (Days)</label>
                  <Input type="number" min="1" value={validity} onChange={(e) => setValidity(Number(e.target.value))} />
                </div>
              </div>

              {/* OTT Included Toggle + OTT Admin Price */}
              <div className={cn(
                "p-4 rounded-2xl border transition-all space-y-4",
                ottIncluded
                  ? "bg-amber-500/10 border-amber-500/50 shadow-inner"
                  : "bg-secondary/20 border-border/40"
              )}>
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <Tv className={cn("w-4 h-4", ottIncluded ? "text-amber-600 dark:text-amber-400" : "text-muted-foreground")} />
                      <h4 className="text-xs font-black uppercase tracking-wider">OTT Included in Package?</h4>
                    </div>
                    <p className="text-[11px] text-muted-foreground mt-0.5">
                      {ottIncluded
                        ? "YES — Package will be highlighted across Super Admin, Admin & Reseller panels."
                        : "NO — Standard package without OTT add-on."}
                    </p>
                  </div>
                  <div className="inline-flex rounded-xl p-1 bg-background border border-border/60 shrink-0">
                    <button
                      type="button"
                      onClick={() => setOttIncluded(true)}
                      className={cn(
                        "px-4 py-1.5 rounded-lg text-xs font-black uppercase transition-all",
                        ottIncluded
                          ? "bg-amber-500 text-white shadow-md"
                          : "text-muted-foreground hover:text-foreground"
                      )}
                    >
                      YES (ON)
                    </button>
                    <button
                      type="button"
                      onClick={() => { setOttIncluded(false); setOttPrice(0); }}
                      className={cn(
                        "px-4 py-1.5 rounded-lg text-xs font-black uppercase transition-all",
                        !ottIncluded
                          ? "bg-secondary text-foreground shadow-sm border border-border/50"
                          : "text-muted-foreground hover:text-foreground"
                      )}
                    >
                      NO (OFF)
                    </button>
                  </div>
                </div>

                {ottIncluded && (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-3 border-t border-amber-500/30 items-center">
                    <div className="space-y-1.5">
                      <label className="text-xs font-medium text-foreground flex items-center gap-1.5">
                        <Tv className="w-3.5 h-3.5 text-muted-foreground" /> OTT Admin Base Price ($)
                      </label>
                      <Input
                        type="number"
                        min="0"
                        step="0.01"
                        value={ottPrice}
                        onChange={(e) => setOttPrice(Number(e.target.value))}
                        placeholder="e.g. 5.00"
                        className="border-amber-500/50 bg-background font-bold"
                      />
                    </div>
                    <div className="text-[11px] text-amber-800 dark:text-amber-200/90 bg-amber-500/10 border border-amber-500/30 rounded-xl p-3">
                      <strong>Per-Admin OTT Pricing:</strong> Default OTT price is <strong>${Number(ottPrice || 0).toFixed(2)}</strong>. You can customize different OTT prices per Admin &amp; Reseller in <strong>Staff Management</strong>.
                    </div>
                  </div>
                )}
              </div>

              <div className="space-y-4 pt-4 border-t border-border/40">
                <div className="flex flex-col md:flex-row gap-4 items-center justify-between">
                  <div>
                    <h4 className="text-sm font-bold uppercase tracking-widest text-primary flex items-center gap-2">
                      <PlaySquare className="w-4 h-4" /> Content Repository
                    </h4>
                    <p className="text-[10px] text-muted-foreground mt-0.5">{selectedChannelIds.length} items currently selected</p>
                  </div>
                  <div className="relative w-full md:w-64">
                    <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-muted-foreground" />
                    <Input 
                      placeholder="Search channels or IDs..." 
                      className="pl-8 h-8 text-xs bg-secondary/20" 
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                    />
                  </div>
                </div>

                <div className="space-y-6 h-[400px] overflow-y-auto pr-2 custom-scrollbar">
                  {filteredGroups.map(([sourceId, group]) => {
                    const groupIds = group.items.map(i => i.id);
                    const selectedInGroup = group.items.filter(i => selectedChannelIds.includes(i.id)).length;
                    
                    return (
                      <div key={sourceId} className="space-y-3">
                        <div className="flex items-center justify-between bg-secondary/30 p-2 rounded-lg border border-border/40 sticky top-0 z-10 backdrop-blur-sm">
                          <div className="flex items-center gap-3">
                             <div className="p-1.5 bg-primary/10 rounded-md">
                                {sourceId === 'MANUAL' ? <Database className="w-3.5 h-3.5 text-primary" /> : <PlaySquare className="w-3.5 h-3.5 text-primary" />}
                             </div>
                             <div>
                               <p className="text-[11px] font-bold uppercase tracking-tight">{group.name}</p>
                               {sourceId !== 'MANUAL' && <p className="text-[8px] text-muted-foreground font-mono">UID: {sourceId}</p>}
                             </div>
                          </div>
                          <div className="flex items-center gap-2">
                            <span className="text-[9px] font-bold px-2 py-0.5 bg-background rounded-full border border-border/40">{selectedInGroup}/{group.items.length}</span>
                            <Button 
                              variant="outline" 
                              size="sm" 
                              className="h-7 text-[10px] font-bold"
                              onClick={() => bulkToggleSource(sourceId, groupIds)}
                            >
                              {selectedInGroup === group.items.length ? "Clear Group" : "Select Group"}
                            </Button>
                          </div>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                          {group.items.map(item => {
                            const isSelected = selectedChannelIds.includes(item.id);
                            return (
                              <div 
                                key={item.id} 
                                onClick={() => toggleChannel(item.id)}
                                className={cn(
                                  "p-3 rounded-xl border transition-all cursor-pointer flex items-center justify-between group",
                                  isSelected 
                                    ? "bg-primary/5 border-primary/50 shadow-inner" 
                                    : "border-border/40 bg-card/40 hover:border-primary/30"
                                )}
                              >
                                <div className="flex items-center gap-3 min-w-0">
                                   <div className={cn(
                                     "w-5 h-5 rounded-md border flex items-center justify-center transition-colors",
                                     isSelected ? "bg-primary border-primary" : "border-muted-foreground/30 group-hover:border-primary/50"
                                   )}>
                                     {isSelected && <CheckCircle2 className="w-3.5 h-3.5 text-white" />}
                                   </div>
                                   <div className="min-w-0">
                                      <p className="text-[11px] font-bold truncate">{item.name}</p>
                                      <div className="flex items-center gap-1.5 mt-0.5">
                                         <span className="text-[8px] text-muted-foreground font-mono opacity-60">ID: {item.id}</span>
                                         {item.isExternal ? (
                                           <span className="text-[7px] bg-amber-500/10 text-amber-500 border border-amber-500/20 px-1 rounded-sm font-black uppercase tracking-tighter">Playlist Channel</span>
                                         ) : (
                                           <span className="text-[7px] bg-blue-500/10 text-blue-500 border border-blue-500/20 px-1 rounded-sm font-black uppercase tracking-tighter">Database Entry</span>
                                         )}
                                      </div>
                                   </div>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                        
                        {selectedInGroup > 0 && (
                          <div className="mt-2 p-3 bg-primary/5 border border-dashed border-primary/20 rounded-xl">
                            <p className="text-[9px] font-black uppercase text-primary/60 mb-2 tracking-widest">Included From {group.name}</p>
                            <div className="flex flex-wrap gap-1.5">
                               {group.items.filter(i => selectedChannelIds.includes(i.id)).map(i => (
                                 <div key={i.id} className="flex items-center gap-1 bg-background border border-primary/20 px-2 py-0.5 rounded-full">
                                    <span className="text-[9px] font-bold text-muted-foreground">{i.name.split(' - ')[0]}</span>
                                    <button onClick={(e) => { e.stopPropagation(); toggleChannel(i.id); }} className="hover:text-destructive">
                                      <X className="w-2.5 h-2.5" />
                                    </button>
                                 </div>
                               ))}
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
            
            <DialogFooter className="p-6 bg-secondary/10 border-t border-border/40">
              <Button onClick={handleSave} className="w-full h-12 shadow-xl shadow-primary/20 text-lg font-bold">
                {editingPackage ? "Apply Tier Changes" : "Confirm Package Design"}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </div>
    </Shell>
  );
}
