
"use client";

import { useEffect, useState } from "react";
import { Shell } from "@/components/layout/Shell";
import { 
  Plus, Search, Edit2, Trash2, Wallet, 
  CheckCircle2, GitBranch, ShieldCheck, Loader2, X,
  Tv
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { 
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogDescription 
} from "@/components/ui/dialog";
import { 
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow 
} from "@/components/ui/table";
import { 
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue 
} from "@/components/ui/select";
import { db } from "@/lib/firebase";
import { 
  collection, onSnapshot, addDoc, deleteDoc, doc, updateDoc, 
  serverTimestamp, runTransaction, query, where, getDocs 
} from "firebase/firestore";
import { AdminAccount, AdminRole, Package } from "@/types";
import { useToast } from "@/hooks/use-toast";
import { useAuth } from "@/hooks/use-auth";
import { cn } from "@/lib/utils";

export default function ResellersPage() {
  const { user: currentUser, isLoading: isAuthLoading } = useAuth();
  const [resellers, setResellers] = useState<AdminAccount[]>([]);
  const [packages, setPackages] = useState<Package[]>([]);
  const [search, setSearch] = useState("");
  const [isAddOpen, setIsAddOpen] = useState(false);
  const [isBalanceOpen, setIsBalanceOpen] = useState(false);
  const [isEditOpen, setIsEditOpen] = useState(false);
  
  const [selectedReseller, setSelectedReseller] = useState<AdminAccount | null>(null);
  const [formName, setFormName] = useState("");
  const [formPartnerCode, setFormPartnerCode] = useState("");
  const [formUser, setFormUser] = useState("");
  const [formPass, setFormPass] = useState("");
  const [formRole, setFormRole] = useState<AdminRole>("RESELLER");
  const [balanceAmount, setBalanceAmount] = useState<number | "">("");
  
  const [selectedPackages, setSelectedPackages] = useState<Record<string, number>>({});
  const [selectedOttPricing, setSelectedOttPricing] = useState<Record<string, number>>({});

  const { toast } = useToast();

  useEffect(() => {
    if (isAuthLoading || !currentUser) return;
    if (currentUser.role === 'RESELLER') return;
    
    const resellersRef = collection(db, "admins");
    const isSuperAdmin = currentUser.role === 'SUPER_ADMIN';

    // SUPER_ADMIN sees all Admin & Reseller staff
    // ADMIN sees their own downstream resellers
    const q = isSuperAdmin 
      ? query(resellersRef, where("role", "in", ["ADMIN", "RESELLER", "SUB_RESELLER"]))
      : query(resellersRef, where("parentId", "==", currentUser.id));

    const unsub = onSnapshot(q, (snap) => {
      setResellers(snap.docs.map(doc => ({ id: doc.id, ...doc.data() } as AdminAccount)));
    });

    const unsubPkgs = onSnapshot(collection(db, "packages"), (snap) => {
      setPackages(snap.docs.map(doc => ({ id: doc.id, ...doc.data() } as Package)));
    });

    return () => { unsub(); unsubPkgs(); };
  }, [currentUser, isAuthLoading]);

  // PROTECTION: STRICT SUPER ADMIN OR ADMIN CHECK
  if (isAuthLoading) {
    return <Shell><div className="flex items-center justify-center h-[60vh]"><Loader2 className="animate-spin text-primary" /></div></Shell>;
  }

  const isManagementRole = currentUser?.role === 'SUPER_ADMIN' || currentUser?.role === 'ADMIN' || currentUser?.role === 'SUB_RESELLER';

  if (!isManagementRole || currentUser?.role === 'RESELLER') {
    return (
      <Shell>
        <div className="flex flex-col items-center justify-center h-[60vh] space-y-4">
          <div className="p-4 bg-destructive/10 rounded-full">
            <X className="w-12 h-12 text-destructive" />
          </div>
          <div className="text-center">
            <h2 className="text-xl font-bold uppercase tracking-widest text-destructive">Access Denied</h2>
            <p className="text-muted-foreground text-sm">You are not authorized to manage other accounts.</p>
          </div>
        </div>
      </Shell>
    );
  }

  const validatePartnerCode = async (code: string) => {
    const cleanCode = code.trim().toUpperCase();
    const q = query(collection(db, "admins"), where("partnerCode", "==", cleanCode));
    const snap = await getDocs(q);
    return snap.empty;
  };

  const handleAddReseller = async () => {
    const cleanPartnerCode = formPartnerCode.trim().toUpperCase();
    const cleanUser = formUser.trim();
    const cleanName = formName.trim();
    const cleanPass = formPass.trim();
    if (!cleanPartnerCode || !cleanUser || !cleanName || !currentUser) return;

    const isCodeUnique = await validatePartnerCode(cleanPartnerCode);
    if (!isCodeUnique) {
      toast({ title: "Validation Error", description: "Partner Code already exists.", variant: "destructive" });
      return;
    }

    const isParentAdmin = currentUser.role === 'ADMIN' || currentUser.role === 'SUB_RESELLER';

    if (isParentAdmin) {
      for (const [pkgId, price] of Object.entries(selectedPackages)) {
        const basePrice = Number(currentUser.packagePricing?.[pkgId] || 0);
        if (!Number.isFinite(Number(price)) || Number(price) < basePrice) {
          toast({ 
            title: "Pricing Error", 
            description: `Package price kam nahi kar sakte. Minimum $${basePrice.toFixed(2)} rakhein (ya badha sakte hain).`, 
            variant: "destructive" 
          });
          return;
        }
        const matchedPkg = packages.find(p => p.id === pkgId);
        if (matchedPkg?.ottIncluded) {
          const baseOttPrice = Number(currentUser.ottPricing?.[pkgId] ?? matchedPkg.ottPrice ?? 0);
          const assignedOttPrice = Number(selectedOttPricing[pkgId] ?? baseOttPrice);
          if (!Number.isFinite(assignedOttPrice) || assignedOttPrice < baseOttPrice) {
            toast({
              title: "OTT Pricing Error",
              description: `${matchedPkg.name} ka OTT price kam nahi kar sakte. Minimum $${baseOttPrice.toFixed(2)} hai, aap sirf badha sakte hain.`,
              variant: "destructive"
            });
            return;
          }
        }
      }
    }

    try {
      const finalRole: AdminRole = isParentAdmin ? 'RESELLER' : formRole;

      const cleanOttPricing: Record<string, number> = {};
      Object.keys(selectedPackages).forEach(pkgId => {
        const pkg = packages.find(p => p.id === pkgId);
        if (pkg?.ottIncluded) {
          const fallbackOtt = isParentAdmin
            ? Number(currentUser.ottPricing?.[pkgId] ?? pkg.ottPrice ?? 0)
            : Number(pkg.ottPrice ?? 0);
          cleanOttPricing[pkgId] = Number(selectedOttPricing[pkgId] ?? fallbackOtt);
        }
      });

      const docData: any = {
        name: cleanName,
        partnerCode: cleanPartnerCode,
        username: cleanUser,
        password: cleanPass,
        role: finalRole,
        balance: 0,
        parentId: currentUser.id,
        parentName: currentUser.name,
        parentPartnerCode: (currentUser.partnerCode || "ROOT").trim().toUpperCase(),
        packagePricing: selectedPackages,
        ottPricing: cleanOttPricing,
        createdAt: serverTimestamp()
      };

      await addDoc(collection(db, "admins"), docData);
      setIsAddOpen(false);
      resetForm();
      toast({ title: "Account Created Successfully" });
    } catch (err: any) {
      toast({ title: "Error Creating Account", description: err.message, variant: "destructive" });
    }
  };

  const handleUpdateReseller = async () => {
    if (!selectedReseller || !currentUser) return;
    const isParentAdmin = currentUser.role === 'ADMIN' || currentUser.role === 'SUB_RESELLER';

    if (isParentAdmin) {
      for (const [pkgId, price] of Object.entries(selectedPackages)) {
        const basePrice = Number(currentUser.packagePricing?.[pkgId] || 0);
        if (!Number.isFinite(Number(price)) || Number(price) < basePrice) {
          toast({
            title: "Pricing Error",
            description: `Package price kam nahi kar sakte. Minimum $${basePrice.toFixed(2)} rakhein (ya badha sakte hain).`,
            variant: "destructive"
          });
          return;
        }
        const matchedPkg = packages.find(p => p.id === pkgId);
        if (matchedPkg?.ottIncluded) {
          const baseOttPrice = Number(currentUser.ottPricing?.[pkgId] ?? matchedPkg.ottPrice ?? 0);
          const assignedOttPrice = Number(selectedOttPricing[pkgId] ?? baseOttPrice);
          if (!Number.isFinite(assignedOttPrice) || assignedOttPrice < baseOttPrice) {
            toast({
              title: "OTT Pricing Error",
              description: `${matchedPkg.name} ka OTT price kam nahi kar sakte. Minimum $${baseOttPrice.toFixed(2)} hai, aap sirf badha sakte hain.`,
              variant: "destructive"
            });
            return;
          }
        }
      }
    }

    try {
      const cleanOttPricing: Record<string, number> = {};
      Object.keys(selectedPackages).forEach(pkgId => {
        const pkg = packages.find(p => p.id === pkgId);
        if (pkg?.ottIncluded) {
          const fallbackOtt = isParentAdmin
            ? Number(currentUser.ottPricing?.[pkgId] ?? pkg.ottPrice ?? 0)
            : Number(pkg.ottPrice ?? 0);
          cleanOttPricing[pkgId] = Number(selectedOttPricing[pkgId] ?? fallbackOtt);
        }
      });

      const updateData: any = {
        name: formName.trim(),
        partnerCode: (selectedReseller.partnerCode || formPartnerCode || "").trim().toUpperCase(),
        username: formUser.trim(),
        password: formPass.trim(),
        packagePricing: selectedPackages,
        ottPricing: cleanOttPricing
      };

      await updateDoc(doc(db, "admins", selectedReseller.id), updateData);
      setIsEditOpen(false);
      resetForm();
      toast({ title: "Account Updated" });
    } catch (err: any) {
      toast({ title: "Update Failed", description: err.message, variant: "destructive" });
    }
  };

  const handleAddBalance = async () => {
    if (!selectedReseller || !balanceAmount || !currentUser) return;
    
    const amountToTransfer = Number(balanceAmount);
    if (isNaN(amountToTransfer) || amountToTransfer <= 0) {
      toast({ title: "Invalid Amount", variant: "destructive" });
      return;
    }

    try {
      const resellerRef = doc(db, "admins", selectedReseller.id);
      const hasUnlimitedBalance = currentUser.role === 'SUPER_ADMIN';
      const senderRef = !hasUnlimitedBalance ? doc(db, "admins", currentUser.id) : null;
      
      await runTransaction(db, async (transaction) => {
        const resellerSnap = await transaction.get(resellerRef);
        let senderSnap = null;
        if (senderRef) {
          senderSnap = await transaction.get(senderRef);
        }

        if (!resellerSnap.exists()) throw new Error("Target account not found");
        
        if (senderRef) {
          if (!senderSnap || !senderSnap.exists()) throw new Error("Your account record was not found");
          const currentSenderBalance = Number(senderSnap.data().balance || 0);
          if (currentSenderBalance < amountToTransfer) {
            throw new Error(`Insufficient balance. Available: $${currentSenderBalance.toFixed(2)}`);
          }
        }

        const currentResellerBalance = Number(resellerSnap.data()?.balance || 0);
        transaction.update(resellerRef, { balance: currentResellerBalance + amountToTransfer });
        
        if (senderRef && senderSnap) {
          const currentSenderBalance = Number(senderSnap.data()?.balance || 0);
          transaction.update(senderRef, { balance: Math.max(0, currentSenderBalance - amountToTransfer) });
        }

        const transRef = doc(collection(db, "transactions"));
        transaction.set(transRef, {
          resellerId: selectedReseller.id,
          resellerName: selectedReseller.name,
          senderId: currentUser.id,
          senderName: currentUser.name,
          type: 'CREDIT',
          amount: amountToTransfer,
          description: `Balance transfer from ${currentUser.name} (${currentUser.role})`,
          timestamp: serverTimestamp()
        });
      });

      setIsBalanceOpen(false);
      setBalanceAmount("");
      toast({ title: "Transfer Successful", description: `$${amountToTransfer.toFixed(2)} sent to ${selectedReseller.name}` });
    } catch (err: any) {
      toast({ title: "Transaction Failed", description: err.message || "An unexpected error occurred", variant: "destructive" });
    }
  };

  const resetForm = () => {
    setFormName(""); setFormPartnerCode(""); setFormUser(""); setFormPass("");
    setFormRole(currentUser?.role === 'SUPER_ADMIN' ? "ADMIN" : "RESELLER");
    setSelectedReseller(null); setSelectedPackages({}); setSelectedOttPricing({});
  };

  const openEdit = (reseller: AdminAccount) => {
    setSelectedReseller(reseller);
    setFormName(reseller.name);
    setFormPartnerCode(reseller.partnerCode);
    setFormUser(reseller.username);
    setFormPass(reseller.password || "");
    setFormRole(reseller.role);
    setSelectedPackages(reseller.packagePricing || {});
    setSelectedOttPricing(reseller.ottPricing || {});
    setIsEditOpen(true);
  };

  const togglePackage = (pkg: Package, basePrice: number, baseOttPrice: number) => {
    const currentlySelected = Object.prototype.hasOwnProperty.call(selectedPackages, pkg.id);
    setSelectedPackages(prev => {
      const next = { ...prev };
      if (currentlySelected) delete next[pkg.id];
      else next[pkg.id] = basePrice;
      return next;
    });
    setSelectedOttPricing(prev => {
      const next = { ...prev };
      if (currentlySelected) {
        delete next[pkg.id];
      } else if (pkg.ottIncluded) {
        next[pkg.id] = baseOttPrice;
      }
      return next;
    });
  };

  const getVisibleRole = (role: AdminRole) => {
    if (role === 'SUB_RESELLER' || role === 'ADMIN') return 'ADMIN';
    return role;
  };

  const isSuperAdmin = currentUser?.role === 'SUPER_ADMIN';
  const isParentAdminRole = currentUser?.role === 'ADMIN' || currentUser?.role === 'SUB_RESELLER';

  return (
    <Shell>
      <div className="space-y-6 animate-grow">
        <div className="flex flex-col md:flex-row gap-4 items-center justify-between">
          <div className="relative w-full md:w-96">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
            <Input placeholder="Search Accounts or Partner Codes..." value={search} onChange={(e) => setSearch(e.target.value)} className="pl-10" />
          </div>
          <Button onClick={() => { resetForm(); setIsAddOpen(true); }} className="gap-2 shadow-lg shadow-primary/20">
            <Plus className="w-4 h-4" /> Create Account
          </Button>
        </div>

        <div className="border border-border/40 rounded-xl bg-card overflow-hidden shadow-xl">
          <Table>
            <TableHeader className="bg-secondary/30">
              <TableRow>
                <TableHead>Account Details</TableHead>
                <TableHead>Role</TableHead>
                <TableHead>Parent Account</TableHead>
                <TableHead>Partner Code</TableHead>
                <TableHead>Balance</TableHead>
                <TableHead className="text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {resellers.filter(r => 
                r.name?.toLowerCase().includes(search.toLowerCase()) || 
                r.partnerCode?.toLowerCase().includes(search.toLowerCase())
              ).map((reseller) => (
                <TableRow key={reseller.id} className="hover:bg-secondary/10 transition-colors">
                  <TableCell>
                    <div className="font-bold flex items-center gap-1.5">
                      <span>{reseller.name}</span>
                    </div>
                    <div className="text-[10px] text-muted-foreground font-mono">{reseller.username}</div>
                  </TableCell>
                  <TableCell>
                    <span className={cn(
                      "px-2 py-0.5 text-[10px] font-bold rounded uppercase",
                      (reseller.role === 'ADMIN' || reseller.role === 'SUB_RESELLER') ? "bg-amber-500/10 text-amber-600 dark:text-amber-500 border border-amber-500/20" : "bg-blue-500/10 text-blue-600 dark:text-blue-400 border border-blue-500/20"
                    )}>
                      {getVisibleRole(reseller.role)}
                    </span>
                  </TableCell>
                  <TableCell>
                    <div className="flex flex-col gap-0.5">
                      <div className="flex items-center gap-1.5 text-[10px] font-bold text-muted-foreground uppercase">
                        <GitBranch className="w-3 h-3 text-primary/40" />
                        {reseller.parentName || "Direct"}
                      </div>
                      {reseller.parentPartnerCode && (
                        <div className="text-[9px] text-muted-foreground font-mono opacity-60 flex items-center gap-1">
                          <ShieldCheck className="w-2.5 h-2.5" />
                          Code: {reseller.parentPartnerCode}
                        </div>
                      )}
                    </div>
                  </TableCell>
                  <TableCell>
                    <span className="px-2 py-1 bg-primary/10 text-primary text-xs font-bold rounded uppercase border border-primary/20 w-fit">
                      {reseller.partnerCode}
                    </span>
                  </TableCell>
                  <TableCell>
                    <div className="flex items-center gap-2 font-bold text-emerald-600 dark:text-emerald-400">
                      <Wallet className="w-3.5 h-3.5" />
                      ${reseller.balance?.toFixed(2) || "0.00"}
                    </div>
                  </TableCell>
                  <TableCell className="text-right space-x-1">
                    <Button 
                      variant="ghost" 
                      size="icon" 
                      title="Transfer Balance"
                      onClick={() => { setSelectedReseller(reseller); setIsBalanceOpen(true); }}
                    >
                      <Wallet className="w-4 h-4 text-emerald-500" />
                    </Button>
                    <Button variant="ghost" size="icon" onClick={() => openEdit(reseller)}><Edit2 className="w-4 h-4" /></Button>
                    <Button variant="ghost" size="icon" className="hover:text-destructive" onClick={() => deleteDoc(doc(db, "admins", reseller.id))}><Trash2 className="w-4 h-4" /></Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>

        <Dialog open={isAddOpen || isEditOpen} onOpenChange={(val) => { if(!val) { setIsAddOpen(false); setIsEditOpen(false); } }}>
          <DialogContent className="sm:max-w-2xl max-h-[90vh] overflow-y-auto">
            <DialogHeader>
              <DialogTitle>
                {isEditOpen ? "Edit Profile" : "Register New Account"}
              </DialogTitle>
              <DialogDescription>
                Configure access credentials, role, and package pricing rules.
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-4 py-4">
              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-2">
                  <label className="text-xs font-bold uppercase text-muted-foreground">Full Name</label>
                  <Input value={formName} onChange={(e) => setFormName(e.target.value)} placeholder="e.g. John Doe" />
                </div>
                <div className="space-y-2">
                  <label className="text-xs font-bold uppercase text-muted-foreground">Partner Code</label>
                  <Input value={formPartnerCode} disabled={isEditOpen} onChange={(e) => setFormPartnerCode(e.target.value.toUpperCase())} placeholder="e.g. MNS-01" />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-2">
                  <label className="text-xs font-bold uppercase text-muted-foreground">Username</label>
                  <Input value={formUser} onChange={(e) => setFormUser(e.target.value)} placeholder="e.g. mns_user" />
                </div>
                <div className="space-y-2">
                  <label className="text-xs font-bold uppercase text-muted-foreground">Password</label>
                  <Input type="text" value={formPass} onChange={(e) => setFormPass(e.target.value)} placeholder="••••••••" />
                </div>
              </div>

              {/* Role Selection */}
              {!isEditOpen && (
                <div className="space-y-2">
                  <label className="text-xs font-bold uppercase text-muted-foreground">Account Type</label>
                  <Select value={formRole} onValueChange={(val: any) => setFormRole(val)}>
                    <SelectTrigger className="font-semibold"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      {isSuperAdmin ? (
                        <>
                          <SelectItem value="ADMIN">ADMIN (Standard Admin)</SelectItem>
                          <SelectItem value="RESELLER">RESELLER</SelectItem>
                        </>
                      ) : (
                        <SelectItem value="RESELLER">RESELLER</SelectItem>
                      )}
                    </SelectContent>
                  </Select>
                </div>
              )}

              {/* Package Pricing Rules */}
              <div className="space-y-3 pt-4 border-t border-border/40">
                <div className="flex items-center justify-between flex-wrap gap-2">
                  <h4 className="text-sm font-bold uppercase text-primary tracking-widest flex items-center gap-2">
                    <ShieldCheck className="w-4 h-4" />
                    Package &amp; OTT Pricing Rules
                  </h4>
                  <span className="text-[10px] font-bold uppercase text-amber-700 dark:text-amber-300 bg-amber-500/10 border border-amber-500/30 px-2 py-0.5 rounded-full">
                    {isParentAdminRole
                      ? "Sirf Price Badha Sakte Hain (Kam Nahi)"
                      : "Custom OTT Price per Admin / Reseller"}
                  </span>
                </div>
                <div className="grid grid-cols-1 gap-2.5">
                  {packages.map(pkg => {
                    const isAllowed = isSuperAdmin || Object.prototype.hasOwnProperty.call(currentUser?.packagePricing || {}, pkg.id);
                    if (!isAllowed) return null;

                    const basePrice = isSuperAdmin
                      ? Number(pkg.price || 0)
                      : Number(currentUser?.packagePricing?.[pkg.id] ?? pkg.price ?? 0);
                    const hasOtt = Boolean(pkg.ottIncluded);
                    const baseOttPrice = hasOtt
                      ? (isSuperAdmin
                        ? Number(pkg.ottPrice || 0)
                        : Number(currentUser?.ottPricing?.[pkg.id] ?? pkg.ottPrice ?? 0))
                      : 0;
                    const isSelected = Object.prototype.hasOwnProperty.call(selectedPackages, pkg.id);
                    const currentPkgVal = selectedPackages[pkg.id] ?? basePrice;
                    const currentOttVal = selectedOttPricing[pkg.id] ?? baseOttPrice;
                    const isPkgTooLow = isParentAdminRole && currentPkgVal < basePrice;
                    const isOttTooLow = isParentAdminRole && hasOtt && currentOttVal < baseOttPrice;

                    return (
                      <div key={pkg.id} className={cn(
                        "p-4 rounded-xl border transition-all flex flex-col sm:flex-row sm:items-center justify-between gap-3",
                        hasOtt
                          ? isSelected
                            ? "border-primary/50 bg-primary/5"
                            : "border-border bg-card hover:border-primary/40"
                          : isSelected
                            ? "bg-primary/5 border-primary/50"
                            : "border-border bg-card"
                      )}>
                        <div className="flex items-center gap-3.5">
                          <button 
                            type="button"
                            onClick={() => togglePackage(pkg, basePrice, baseOttPrice)}
                            className={cn(
                              "w-5 h-5 rounded-full border flex items-center justify-center transition-colors shrink-0",
                              isSelected ? "bg-primary border-primary" : "border-muted-foreground"
                            )}
                          >
                            {isSelected && <CheckCircle2 className="w-3.5 h-3.5 text-primary-foreground" />}
                          </button>
                          <div className="space-y-0.5">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <p className="text-sm font-medium text-foreground">{pkg.name}</p>
                              {hasOtt ? (
                                <span className="text-xs text-primary font-medium">
                                  · OTT included
                                </span>
                              ) : null}
                            </div>
                            <div className="flex items-center gap-3 flex-wrap text-[10px] text-muted-foreground uppercase font-bold tracking-wider">
                              <span>Base Pkg: ${basePrice.toFixed(2)}</span>
                              {hasOtt && (
                                <span className="text-amber-700 dark:text-amber-300 flex items-center gap-1">
                                  <Tv className="w-3 h-3" /> Base OTT: ${baseOttPrice.toFixed(2)}
                                </span>
                              )}
                            </div>
                          </div>
                        </div>
                        {isSelected && (
                          <div className="flex items-start gap-3 flex-wrap pl-9 sm:pl-0">
                            <div className="space-y-1">
                              <label className="text-[9px] font-bold uppercase text-muted-foreground block">Pkg Price ($)</label>
                              <div className="flex items-center gap-1">
                                <span className="text-xs font-bold text-emerald-600 dark:text-emerald-400">$</span>
                                <Input 
                                  type="number"
                                  min={isParentAdminRole ? basePrice : 0}
                                  step="0.01"
                                  className={cn(
                                    "w-24 h-9 text-xs font-bold",
                                    isPkgTooLow && "border-rose-500 text-rose-600 dark:text-rose-400"
                                  )}
                                  value={currentPkgVal}
                                  onChange={(e) => setSelectedPackages(prev => ({...prev, [pkg.id]: Number(e.target.value)}))}
                                  onBlur={(e) => {
                                    const val = Number(e.target.value);
                                    if (isParentAdminRole && (!Number.isFinite(val) || val < basePrice)) {
                                      setSelectedPackages(prev => ({ ...prev, [pkg.id]: basePrice }));
                                      toast({
                                        title: "Minimum Pkg Price Enforced",
                                        description: `Minimum package price $${basePrice.toFixed(2)} hai. Aap sirf badha sakte hain.`,
                                        variant: "destructive"
                                      });
                                    }
                                  }}
                                />
                              </div>
                              {isParentAdminRole && (
                                <p className={cn("text-[9px] font-mono", isPkgTooLow ? "text-rose-500 font-bold" : "text-muted-foreground")}>
                                  Min: ${basePrice.toFixed(2)} (↑ only)
                                </p>
                              )}
                            </div>
                            {hasOtt && (
                              <div className="space-y-1">
                                <label className="text-[9px] font-black uppercase text-amber-700 dark:text-amber-300 block">OTT Price ($)</label>
                                <div className="flex items-center gap-1">
                                  <span className="text-xs font-bold text-amber-600 dark:text-amber-400">$</span>
                                  <Input 
                                    type="number"
                                    min={isParentAdminRole ? baseOttPrice : 0}
                                    step="0.01"
                                    className={cn(
                                      "w-24 h-9 text-xs font-bold border-amber-500/50 bg-amber-500/5",
                                      isOttTooLow && "border-rose-500 text-rose-600 dark:text-rose-400 bg-rose-500/5"
                                    )}
                                    value={currentOttVal}
                                    onChange={(e) => setSelectedOttPricing(prev => ({...prev, [pkg.id]: Number(e.target.value)}))}
                                    onBlur={(e) => {
                                      const val = Number(e.target.value);
                                      if (isParentAdminRole && (!Number.isFinite(val) || val < baseOttPrice)) {
                                        setSelectedOttPricing(prev => ({ ...prev, [pkg.id]: baseOttPrice }));
                                        toast({
                                          title: "OTT Price Kam Nahi Kar Sakte",
                                          description: `Minimum OTT price $${baseOttPrice.toFixed(2)} hai, aap sirf badha sakte hain.`,
                                          variant: "destructive"
                                        });
                                      }
                                    }}
                                  />
                                </div>
                                {isParentAdminRole && (
                                  <p className={cn("text-[9px] font-mono", isOttTooLow ? "text-rose-500 font-bold" : "text-amber-700 dark:text-amber-300")}>
                                    Min: ${baseOttPrice.toFixed(2)} (↑ only)
                                  </p>
                                )}
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
            <DialogFooter>
              <Button onClick={isEditOpen ? handleUpdateReseller : handleAddReseller} className="w-full h-12 shadow-lg shadow-primary/20">
                {isEditOpen ? "Apply Changes" : "Register Account"}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        <Dialog open={isBalanceOpen} onOpenChange={setIsBalanceOpen}>
          <DialogContent className="sm:max-w-md">
            <DialogHeader>
              <DialogTitle>Transfer Funds</DialogTitle>
              <DialogDescription>Update balance for {selectedReseller?.name}&apos;s account.</DialogDescription>
            </DialogHeader>
            <div className="py-6 space-y-6">
              <div className="p-6 bg-emerald-500/10 rounded-2xl border border-emerald-500/20 shadow-inner">
                <p className="text-[10px] text-muted-foreground uppercase font-bold tracking-widest mb-1">Your Available Funds</p>
                <p className="text-3xl font-bold text-emerald-600 dark:text-emerald-400">
                  {isSuperAdmin ? "∞ Unlimited (Super Admin)" : `$${currentUser?.balance?.toFixed(2) || "0.00"}`}
                </p>
              </div>
              <div className="space-y-2">
                <label className="text-xs font-bold uppercase text-muted-foreground">Transfer Amount ($)</label>
                <Input type="number" value={balanceAmount} onChange={(e) => setBalanceAmount(e.target.value === "" ? "" : Number(e.target.value))} placeholder="0.00" className="h-12 font-bold text-lg" />
              </div>
            </div>
            <DialogFooter>
              <Button onClick={handleAddBalance} className="w-full h-12">Authorize Transfer</Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </div>
    </Shell>
  );
}
