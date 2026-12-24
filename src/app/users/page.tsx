
"use client";

import { useEffect, useState, useRef } from "react";
import { Shell } from "@/components/layout/Shell";
import { 
  MoreHorizontal, Search, Plus, Trash2, Edit2, 
  Zap, UserCircle, GitBranch, Loader2, X, Monitor, Users2, Filter,
  KeyRound, Copy, Check, RefreshCw, ShieldCheck, RotateCcw, Tv
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { 
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow 
} from "@/components/ui/table";
import { 
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter
} from "@/components/ui/dialog";
import { 
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue 
} from "@/components/ui/select";
import { db } from "@/lib/firebase";
import { 
  collection, onSnapshot, addDoc, deleteDoc, doc, updateDoc, 
  serverTimestamp, runTransaction, query, where, getDocs, writeBatch 
} from "firebase/firestore";
import { User, UserStatus, Package, AdminAccount } from "@/types";
import { useToast } from "@/hooks/use-toast";
import { useAuth } from "@/hooks/use-auth";
import { cn } from "@/lib/utils";
import { generate4DigitUserCode } from "@/lib/user-code";

export default function UsersPage() {
  const { user: currentUserAccount, isAuthenticated, isLoading: isAuthLoading } = useAuth();
  const [users, setUsers] = useState<User[]>([]);
  const [packages, setPackages] = useState<Package[]>([]);
  const [search, setSearch] = useState("");
  const [selectedStatusFilter, setSelectedStatusFilter] = useState<string>("ALL");
  const [isDataLoading, setIsDataLoading] = useState(true);
  const [isRecharging, setIsRecharging] = useState(false);
  
  // Resellers belonging to this Admin (if current role is ADMIN / SUB_RESELLER)
  const [myResellers, setMyResellers] = useState<AdminAccount[]>([]);
  const [selectedResellerFilter, setSelectedResellerFilter] = useState<string>("ALL");
  const [formResellerId, setFormResellerId] = useState<string>("DIRECT");

  const [isAddOpen, setIsAddOpen] = useState(false);
  const [isSubmittingUser, setIsSubmittingUser] = useState(false);
  const [isEditOpen, setIsEditOpen] = useState(false);
  const [isActionOpen, setIsActionOpen] = useState(false);
  const [isRechargeOpen, setIsRechargeOpen] = useState(false);
  const [isDeleteConfirmOpen, setIsDeleteConfirmOpen] = useState(false);

  const [currentUser, setCurrentUser] = useState<User | null>(null);
  const [formName, setFormName] = useState("");
  const [formMac, setFormMac] = useState("");
  const [formUserCode, setFormUserCode] = useState("");
  const [formVerifyCode, setFormVerifyCode] = useState("");
  const [formStbId, setFormStbId] = useState("");
  const [formStatus, setFormStatus] = useState<UserStatus>("PENDING");
  const [copiedCodeId, setCopiedCodeId] = useState<string | null>(null);
  const [clearingVerifyId, setClearingVerifyId] = useState<string | null>(null);
  const [isBatchGenerating, setIsBatchGenerating] = useState(false);
  const [isBatchConfirmOpen, setIsBatchConfirmOpen] = useState(false);
  
  const { toast } = useToast();

  useEffect(() => {
    if (isAuthLoading || !currentUserAccount || !isAuthenticated) return;

    const usersRef = collection(db, "users");
    const adminsRef = collection(db, "admins");
    let unsubUsers = () => {};
    let unsubResellers = () => {};

    if (currentUserAccount.role === 'SUPER_ADMIN') {
      const q = query(usersRef);
      unsubUsers = onSnapshot(q, (snap) => {
        setUsers(snap.docs.map(doc => ({ id: doc.id, ...doc.data() } as User)));
        setIsDataLoading(false);
      }, (err) => {
        console.error("Users listener error:", err);
        setIsDataLoading(false);
      });
    } else if (currentUserAccount.role === 'ADMIN' || currentUserAccount.role === 'SUB_RESELLER') {
      // Normal ADMIN: query resellers created by/under this Admin
      const qResellers = query(adminsRef, where("parentId", "==", currentUserAccount.id));
      
      unsubResellers = onSnapshot(qResellers, (resellerSnap) => {
        const fetchedResellers = resellerSnap.docs.map(doc => ({ id: doc.id, ...doc.data() } as AdminAccount));
        setMyResellers(fetchedResellers);

        const resellerIds = new Set(fetchedResellers.map(r => r.id));
        const resellerCodes = new Set(
          fetchedResellers
            .map(r => r.partnerCode?.toUpperCase())
            .filter(Boolean)
        );
        const myAdminId = currentUserAccount.id;
        const myAdminCode = currentUserAccount.partnerCode?.toUpperCase();

        // Listen to all users and strictly filter to ONLY this Admin's resellers' users (and direct users)
        if (unsubUsers) unsubUsers();
        unsubUsers = onSnapshot(usersRef, (uSnap) => {
          const allUsers = uSnap.docs.map(doc => ({ id: doc.id, ...doc.data() } as User));
          
          const filtered = allUsers.filter(u => {
            // Direct admin link
            if (u.adminId && u.adminId === myAdminId) return true;
            if (u.adminPartnerCode && myAdminCode && u.adminPartnerCode.toUpperCase() === myAdminCode) return true;
            
            // Link through this admin's resellers
            if (u.resellerId && resellerIds.has(u.resellerId)) return true;
            if (u.partnerCode && resellerCodes.has(u.partnerCode.toUpperCase())) return true;
            
            // Direct users created by this admin
            if (u.resellerId === myAdminId) return true;
            if (u.partnerCode && myAdminCode && u.partnerCode.toUpperCase() === myAdminCode) return true;

            return false;
          });

          setUsers(filtered);
          setIsDataLoading(false);
        }, (err) => {
          console.error("Admin users listener error:", err);
          setIsDataLoading(false);
        });
      }, (err) => {
        console.error("Resellers listener error:", err);
        setIsDataLoading(false);
      });
    } else {
      // RESELLER: View only their own users (robust resellerId + case-insensitive partnerCode match)
      const myResellerId = currentUserAccount.id;
      const myPartnerCode = currentUserAccount.partnerCode?.toUpperCase();
      unsubUsers = onSnapshot(usersRef, (snap) => {
        const allUsers = snap.docs.map(doc => ({ id: doc.id, ...doc.data() } as User));
        const myUsers = allUsers.filter(u => 
          u.resellerId === myResellerId || 
          (myPartnerCode && u.partnerCode?.toUpperCase() === myPartnerCode)
        );
        setUsers(myUsers);
        setIsDataLoading(false);
      }, (err) => {
        console.error("Users listener error:", err);
        setIsDataLoading(false);
      });
    }

    const unsubPkgs = onSnapshot(collection(db, "packages"), (snap) => {
      setPackages(snap.docs.map(doc => ({ id: doc.id, ...doc.data() } as Package)));
    });

    return () => { 
      unsubUsers(); 
      unsubResellers();
      unsubPkgs(); 
    };
  }, [currentUserAccount, isAuthenticated, isAuthLoading]);

  if (isAuthLoading) {
    return <Shell><div className="flex items-center justify-center h-[60vh]"><Loader2 className="animate-spin text-primary" /></div></Shell>;
  }

  const handleCopyUserCode = (code: string, id: string) => {
    if (!code) return;
    navigator.clipboard.writeText(code);
    setCopiedCodeId(id);
    toast({ title: "User Code Copied", description: `Code ${code} copied to clipboard.` });
    setTimeout(() => setCopiedCodeId(null), 2000);
  };

  const allUsersNeedingCode = users.filter(u => !u.userCode || u.userCode.trim() === "");

  const handleBatchAssignUserCodes = async () => {
    // Find all users missing a user code
    const targets = users.filter(u => !u.userCode || u.userCode.trim() === "");
    if (targets.length === 0) {
      toast({
        title: "All Users Have Codes",
        description: "All customer accounts already have a 4-digit User Code assigned."
      });
      setIsBatchConfirmOpen(false);
      return;
    }

    setIsBatchGenerating(true);
    try {
      const existingCodes = new Set<string>();
      users.forEach(u => {
        if (u.userCode) existingCodes.add(u.userCode.toUpperCase());
      });

      let updatedCount = 0;
      // Firestore batch supports up to 500 operations per batch
      for (let i = 0; i < targets.length; i += 450) {
        const chunk = targets.slice(i, i + 450);
        const batch = writeBatch(db);
        for (const u of chunk) {
          const newCode = generate4DigitUserCode(existingCodes);
          existingCodes.add(newCode);

          const uRef = doc(db, "users", u.id);
          batch.update(uRef, {
            userCode: newCode,
            verifyCode: u.verifyCode !== undefined ? u.verifyCode : ""
          });
          updatedCount++;
        }
        await batch.commit();
      }

      setIsBatchConfirmOpen(false);
      toast({
        title: "Batch User Codes Assigned Successfully!",
        description: `Sabhi ${updatedCount} users ko unique 4-character User Code (e.g. A9H4) assign kar diya gaya hai.`
      });
    } catch (err: any) {
      console.error("Batch assignment error:", err);
      toast({
        title: "Batch Generation Failed",
        description: err.message || "Failed to batch assign user codes.",
        variant: "destructive"
      });
    } finally {
      setIsBatchGenerating(false);
    }
  };

  const handleQuickGenerateSingle = async (user: User) => {
    try {
      const existingCodes = new Set<string>(
        users.map(u => u.userCode?.toUpperCase()).filter(Boolean) as string[]
      );
      const newCode = generate4DigitUserCode(existingCodes);
      await updateDoc(doc(db, "users", user.id), {
        userCode: newCode,
        verifyCode: user.verifyCode !== undefined ? user.verifyCode : ""
      });
      toast({
        title: "User Code Added!",
        description: `User "${user.name || user.macAddress}" assigned code: ${newCode}`
      });
    } catch (err: any) {
      console.error("Single code generate error:", err);
      toast({
        title: "Failed to Add Code",
        description: err.message || "Could not generate user code.",
        variant: "destructive"
      });
    }
  };

  const handleClearVerifyCode = async (targetUser: User, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    if (!targetUser) return;
    setClearingVerifyId(targetUser.id);
    try {
      await updateDoc(doc(db, "users", targetUser.id), {
        verifyCode: ""
      });
      if (currentUser?.id === targetUser.id) {
        setCurrentUser(prev => prev ? { ...prev, verifyCode: "" } : null);
        setFormVerifyCode("");
      }
      toast({
        title: "App Verify Code Cleared",
        description: `${targetUser.name || targetUser.macAddress} ka App Verify Code clear kar diya gaya hai. Ab naye device se connect kar sakte hain.`
      });
    } catch (err: any) {
      console.error("Clear verify code error:", err);
      toast({
        title: "Clear Failed",
        description: err.message || "Could not clear App Verify Code.",
        variant: "destructive"
      });
    } finally {
      setClearingVerifyId(null);
    }
  };

  // Automatic atomic generation: when any admin/reseller opens this panel, any user without a code is auto-assigned
  const autoHealedPageRef = useRef(false);
  useEffect(() => {
    if (isDataLoading || users.length === 0) return;
    const missing = users.filter(u => !u.userCode || u.userCode.trim() === "");
    if (missing.length > 0 && !isBatchGenerating && !autoHealedPageRef.current) {
      autoHealedPageRef.current = true;
      handleBatchAssignUserCodes().finally(() => {
        setTimeout(() => {
          autoHealedPageRef.current = false;
        }, 3000);
      });
    }
  }, [users, isDataLoading, isBatchGenerating]);

  const handleAddUser = async (overrideData?: { name: string; macAddress: string; userCode?: string }) => {
    if (!currentUserAccount) return;

    const nameToUse = overrideData?.name !== undefined ? overrideData.name : formName;
    const macToUse = overrideData?.macAddress !== undefined ? overrideData.macAddress : formMac;

    if (!nameToUse.trim()) {
      toast({ title: "Name Required", description: "Please enter a customer name.", variant: "destructive" });
      return;
    }
    if (!macToUse.trim()) {
      toast({ title: "MAC Required", description: "Please provide a valid device MAC address.", variant: "destructive" });
      return;
    }

    const cleanMac = macToUse.toUpperCase().trim();

    // Prepare 4-digit user code
    const existingCodes = new Set<string>(
      users.map(u => u.userCode?.toUpperCase()).filter(Boolean) as string[]
    );

    let codeToUse = (overrideData?.userCode || formUserCode || "").trim().toUpperCase();
    if (!codeToUse || codeToUse.length !== 4) {
      codeToUse = generate4DigitUserCode(existingCodes);
    }

    if (existingCodes.has(codeToUse)) {
      codeToUse = generate4DigitUserCode(existingCodes);
    }

    const isSuperAdmin = currentUserAccount.role === 'SUPER_ADMIN';
    const isAdmin = currentUserAccount.role === 'ADMIN' || currentUserAccount.role === 'SUB_RESELLER';

    let adminId = "";
    let adminName = "";
    let adminPartnerCode = "";
    let resellerId = currentUserAccount.id;
    let resellerName = currentUserAccount.name;
    let directPartnerCode = (currentUserAccount.partnerCode || "ROOT").trim().toUpperCase();

    if (isSuperAdmin) {
      adminId = "ROOT";
      adminName = "Direct";
      adminPartnerCode = "ROOT";
    } else if (isAdmin) {
      adminId = currentUserAccount.id;
      adminName = currentUserAccount.name;
      adminPartnerCode = (currentUserAccount.partnerCode || "").trim().toUpperCase();

      // Check if admin selected one of their resellers
      if (formResellerId && formResellerId !== "DIRECT") {
        const targetReseller = myResellers.find(r => r.id === formResellerId);
        if (targetReseller) {
          resellerId = targetReseller.id;
          resellerName = targetReseller.name;
          directPartnerCode = (targetReseller.partnerCode || "").trim().toUpperCase();
        }
      }
    } else {
      adminId = currentUserAccount.parentId || "ROOT";
      adminName = currentUserAccount.parentName || "Direct";
      adminPartnerCode = (currentUserAccount.parentPartnerCode || "ROOT").trim().toUpperCase();
      resellerId = currentUserAccount.id;
      resellerName = currentUserAccount.name;
      directPartnerCode = (currentUserAccount.partnerCode || "").trim().toUpperCase();
    }

    setIsSubmittingUser(true);
    try {
      // Check if user with this MAC already exists
      const existingQuery = query(collection(db, "users"), where("macAddress", "==", cleanMac));
      const existingSnap = await getDocs(existingQuery);
      if (!existingSnap.empty) {
        toast({ 
          title: "Duplicate Device", 
          description: `A customer with MAC ${cleanMac} already exists in the system.`, 
          variant: "destructive" 
        });
        setIsSubmittingUser(false);
        return;
      }

      const userData: any = {
        name: nameToUse.trim(),
        macAddress: cleanMac,
        userCode: codeToUse,
        verifyCode: "", // blank initially; will be filled by app
        status: "PENDING" as UserStatus, // Status is strictly PENDING upon creation
        expiryDate: null,
        packageId: "",
        packageName: "None",
        resellerId: resellerId,
        resellerName: resellerName,
        adminId: adminId,
        adminName: adminName,
        adminPartnerCode: adminPartnerCode,
        partnerCode: directPartnerCode, 
        createdAt: serverTimestamp(),
        lastActive: serverTimestamp()
      };

      await addDoc(collection(db, "users"), userData);
      setIsAddOpen(false);
      resetForm();
      toast({ 
        title: "Customer Added Successfully", 
        description: `${nameToUse} (${cleanMac}) added. User Code: ${codeToUse}` 
      });
    } catch (err: any) {
      console.error("Error creating user:", err);
      toast({ title: "Submission Error", description: err.message || "Failed to add user", variant: "destructive" });
    } finally {
      setIsSubmittingUser(false);
    }
  };

  const handleUpdateUser = async () => {
    if (!currentUser) return;
    try {
      const updateData: any = { 
        name: formName,
        verifyCode: formVerifyCode.trim()
      };
      if (currentUserAccount?.role === 'SUPER_ADMIN') {
        updateData.userCode = formUserCode.trim().toUpperCase();
        updateData.status = formStatus;
        updateData.stbId = formStbId;
      }
      await updateDoc(doc(db, "users", currentUser.id), updateData);
      setIsEditOpen(false);
      setIsActionOpen(false);
      toast({ title: "Profile Updated", description: "Customer profile and verification settings updated." });
    } catch (err) {
      toast({ title: "Update Failed", variant: "destructive" });
    }
  };

  const handleDeleteUser = async () => {
    if (!currentUser) return;
    try {
      await deleteDoc(doc(db, "users", currentUser.id));
      setIsDeleteConfirmOpen(false);
      setIsActionOpen(false);
      toast({ title: "User Removed" });
    } catch (err) {
      toast({ title: "Error", variant: "destructive" });
    }
  };

  const handleRecharge = async (pkg: Package) => {
    if (!currentUser || !currentUserAccount || isRecharging) return;
    
    if (currentUser.status === 'ACTIVE') {
      toast({ variant: "destructive", title: "Active Subscription", description: "This user already has a valid plan." });
      return;
    }

    const pkgPrice = Number(currentUserAccount.packagePricing?.[pkg.id] ?? pkg.price ?? 0);
    const ottPrice = pkg.ottIncluded
      ? Number(currentUserAccount.ottPricing?.[pkg.id] ?? pkg.ottPrice ?? 0)
      : 0;
    const salePrice = pkgPrice + ottPrice;
    const hasUnlimitedBalance = currentUserAccount.role === 'SUPER_ADMIN';

    if (!hasUnlimitedBalance && (currentUserAccount.balance || 0) < salePrice) {
      toast({ variant: "destructive", title: "Insufficient Funds", description: `Transfer failed. Required: $${salePrice.toFixed(2)}` });
      return;
    }

    setIsRecharging(true);
    try {
      await runTransaction(db, async (transaction) => {
        const userRef = doc(db, "users", currentUser.id);
        const resellerRef = !hasUnlimitedBalance ? doc(db, "admins", currentUserAccount.id) : null;
        
        let resellerSnap = null;
        let adminRef = null;
        let adminSnap = null;
        let profit = 0;

        if (resellerRef) {
          resellerSnap = await transaction.get(resellerRef);
          if (!resellerSnap.exists()) throw new Error("Account record missing");
          if ((resellerSnap.data().balance || 0) < salePrice) throw new Error("Balance insufficient");

          const parentId = resellerSnap.data().parentId;
          if (parentId && parentId !== 'seed_admin') {
            adminRef = doc(db, "admins", parentId);
            adminSnap = await transaction.get(adminRef);
            
            if (adminSnap.exists() && adminSnap.data().role === 'ADMIN') {
              const adminData = adminSnap.data();
              const adminPkgCost = Number(adminData.packagePricing?.[pkg.id] ?? pkg.price ?? 0);
              const adminOttCost = pkg.ottIncluded
                ? Number(adminData.ottPricing?.[pkg.id] ?? pkg.ottPrice ?? 0)
                : 0;
              profit = salePrice - (adminPkgCost + adminOttCost);
            }
          }
        }

        const now = new Date();
        const expiry = new Date(now.setDate(now.getDate() + pkg.validityDays));
        const expiryStr = expiry.toISOString().split('T')[0];
        
        transaction.update(userRef, {
          status: "ACTIVE",
          packageId: pkg.id,
          packageName: pkg.name,
          ottIncluded: Boolean(pkg.ottIncluded),
          expiryDate: expiryStr
        });

        if (resellerRef && resellerSnap) {
          transaction.update(resellerRef, { balance: (resellerSnap.data().balance || 0) - salePrice });
          transaction.set(doc(collection(db, "transactions")), {
            resellerId: currentUserAccount.id,
            resellerName: currentUserAccount.name,
            type: 'DEBIT',
            amount: salePrice,
            description: `Recharge: ${currentUser.name} (${pkg.name}${pkg.ottIncluded ? " + OTT" : ""})`,
            timestamp: serverTimestamp()
          });

          if (adminRef && adminSnap && profit > 0) {
            transaction.update(adminRef, { balance: (adminSnap.data()?.balance || 0) + profit });
            transaction.set(doc(collection(db, "transactions")), {
              resellerId: adminSnap.id,
              resellerName: adminSnap.data()?.name || '',
              senderId: currentUserAccount.id,
              senderName: currentUserAccount.name,
              type: 'CREDIT',
              amount: profit,
              description: `Profit/Commission: ${currentUserAccount.name} recharge for ${currentUser.name}`,
              timestamp: serverTimestamp()
            });
          }
        }
      });

      setIsRechargeOpen(false);
      setIsActionOpen(false);
      toast({ title: "Recharge Successful", description: `${currentUser.name} is now active.` });
    } catch (err: any) {
      toast({ title: "Transaction Error", description: err.message || "Failed to process recharge", variant: "destructive" });
    } finally {
      setIsRecharging(false);
    }
  };

  const resetForm = () => {
    const existingCodes = new Set<string>(
      users.map(u => u.userCode?.toUpperCase()).filter(Boolean) as string[]
    );
    setFormName(""); 
    setFormMac(""); 
    setFormStbId("");
    setFormStatus("PENDING"); 
    setFormResellerId("DIRECT");
    setFormUserCode(generate4DigitUserCode(existingCodes));
    setFormVerifyCode("");
    setCurrentUser(null);
  };

  const openEdit = (user: User) => {
    const existingCodes = new Set<string>(
      users.filter(u => u.id !== user.id).map(u => u.userCode?.toUpperCase()).filter(Boolean) as string[]
    );
    setCurrentUser(user);
    setFormName(user.name || "");
    setFormMac(user.macAddress || "");
    setFormStbId(user.stbId || "");
    setFormStatus(user.status || "PENDING");
    setFormUserCode(user.userCode || generate4DigitUserCode(existingCodes));
    setFormVerifyCode(user.verifyCode || "");
    setIsEditOpen(true);
  };

  // Robust null-safe filter logic
  const scopedUsers = users.filter(u => {
    if (selectedResellerFilter !== "ALL") {
      if (selectedResellerFilter === "DIRECT") {
        const isDirect = (u.resellerId === currentUserAccount?.id) || 
          (u.partnerCode?.toUpperCase() === currentUserAccount?.partnerCode?.toUpperCase());
        if (!isDirect) return false;
      } else {
        const target = myResellers.find(r => r.id === selectedResellerFilter);
        const matchesReseller = u.resellerId === selectedResellerFilter || 
          (target && u.partnerCode?.toUpperCase() === target.partnerCode?.toUpperCase());
        if (!matchesReseller) return false;
      }
    }
    return true;
  });

  const usersNeedingUserCode = scopedUsers.filter(u => !u.userCode || u.userCode.trim() === "");

  const statusCounts = {
    ALL: scopedUsers.length,
    ACTIVE: scopedUsers.filter(u => u.status === 'ACTIVE').length,
    PENDING: scopedUsers.filter(u => u.status === 'PENDING').length,
    EXPIRED: scopedUsers.filter(u => u.status === 'EXPIRED').length,
    MISSING_CODE: usersNeedingUserCode.length,
  };

  const filteredUsers = scopedUsers.filter(u => {
    if (selectedStatusFilter === "MISSING_CODE") {
      if (u.userCode && u.userCode.trim() !== "") return false;
    } else if (selectedStatusFilter !== "ALL" && u.status !== selectedStatusFilter) {
      return false;
    }

    const s = search.toLowerCase();
    return (
      String(u.name || "").toLowerCase().includes(s) || 
      String(u.macAddress || "").toLowerCase().includes(s) || 
      String(u.userCode || "").toLowerCase().includes(s) || 
      String(u.verifyCode || "").toLowerCase().includes(s) || 
      String(u.partnerCode || "").toLowerCase().includes(s) || 
      String(u.resellerName || "").toLowerCase().includes(s) || 
      String(u.stbId || "").toLowerCase().includes(s) || 
      String(u.adminPartnerCode || "").toLowerCase().includes(s)
    );
  });

  const isAdminOrSub = currentUserAccount?.role === 'ADMIN' || currentUserAccount?.role === 'SUB_RESELLER';

  return (
    <Shell>
      <div className="space-y-6 animate-grow">
        {isAdminOrSub && (
          <div className="flex flex-wrap items-center justify-between gap-3 p-3.5 rounded-xl bg-amber-500/10 border border-amber-500/20 text-xs text-amber-800 dark:text-amber-300">
            <div className="flex items-center gap-2">
              <Users2 className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
              <span>
                Viewing customer accounts managed under your <strong>{myResellers.length}</strong> assigned reseller{myResellers.length === 1 ? '' : 's'}.
              </span>
            </div>
            <div className="font-mono text-[11px] bg-amber-500/20 px-2.5 py-0.5 rounded-md text-amber-900 dark:text-amber-200">
              Total Found: {users.length}
            </div>
          </div>
        )}

        {/* Toolbar & Filters */}
        <div className="flex flex-col gap-3.5">
          <div className="flex flex-col md:flex-row gap-4 items-center justify-between">
            <div className="flex flex-1 flex-col sm:flex-row gap-3 w-full md:w-auto">
              <div className="relative w-full md:w-80">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
                <Input placeholder="Search user, code, or STB..." value={search} onChange={(e) => setSearch(e.target.value)} className="pl-10" />
              </div>
              {isAdminOrSub && myResellers.length > 0 && (
                <div className="w-full sm:w-64">
                  <Select value={selectedResellerFilter} onValueChange={setSelectedResellerFilter}>
                    <SelectTrigger className="w-full bg-secondary/30 border-border/60 text-xs font-semibold">
                      <SelectValue placeholder="Filter by Reseller" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="ALL">All My Resellers ({users.length})</SelectItem>
                      <SelectItem value="DIRECT">Direct (Admin Own)</SelectItem>
                      {myResellers.map(r => (
                        <SelectItem key={r.id} value={r.id}>
                          {r.name} ({r.partnerCode})
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2.5 w-full md:w-auto">
              {currentUserAccount?.role === 'SUPER_ADMIN' && (
                <Button 
                  variant="outline" 
                  onClick={() => setIsBatchConfirmOpen(true)}
                  className={cn(
                    "gap-2 text-xs font-medium w-full sm:w-auto",
                    usersNeedingUserCode.length > 0 
                      ? "border-amber-500/40 bg-amber-500/10 text-amber-800 dark:text-amber-300 hover:bg-amber-500/15" 
                      : "border-border hover:bg-secondary"
                  )}
                  title="Automatically generate and assign 4-digit User Codes to all existing users missing a code"
                >
                  <KeyRound className="w-3.5 h-3.5" />
                  Auto-assign codes
                  {usersNeedingUserCode.length > 0 && (
                    <span className="text-[11px] font-mono text-amber-700 dark:text-amber-300">
                      ({usersNeedingUserCode.length})
                    </span>
                  )}
                </Button>
              )}

              <Button onClick={() => { resetForm(); setIsAddOpen(true); }} className="w-full sm:w-auto gap-1.5 font-medium">
                <Plus className="w-4 h-4" /> Add user
              </Button>
            </div>
          </div>

          {/* Quick Status Filter Cohort Bar */}
          <div className="flex flex-wrap items-center justify-between gap-2.5 px-3.5 py-2.5 rounded-xl bg-card border border-border/40 shadow-sm">
            <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
              <div className="flex items-center gap-1.5 text-xs font-bold text-muted-foreground mr-1">
                <Filter className="w-3.5 h-3.5 text-primary" />
                <span>Cohort:</span>
              </div>

              {/* All Cohort */}
              <button
                type="button"
                onClick={() => setSelectedStatusFilter("ALL")}
                className={cn(
                  "flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-all border",
                  selectedStatusFilter === "ALL"
                    ? "bg-primary/20 text-primary border-primary/50 shadow-sm"
                    : "bg-secondary/40 text-muted-foreground border-border/40 hover:bg-secondary hover:text-foreground"
                )}
              >
                <span>All</span>
                <span className={cn(
                  "px-1.5 py-0.5 rounded-md text-[10px] font-mono leading-none",
                  selectedStatusFilter === "ALL" ? "bg-primary text-black font-black" : "bg-muted text-muted-foreground"
                )}>
                  {statusCounts.ALL}
                </span>
              </button>

              {/* Active Cohort */}
              <button
                type="button"
                onClick={() => setSelectedStatusFilter("ACTIVE")}
                className={cn(
                  "flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-all border",
                  selectedStatusFilter === "ACTIVE"
                    ? "bg-emerald-500/20 text-emerald-400 border-emerald-500/60 shadow-[0_0_12px_rgba(16,185,129,0.25)]"
                    : "bg-secondary/40 text-muted-foreground border-border/40 hover:bg-secondary hover:text-emerald-400"
                )}
              >
                <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse"></span>
                <span>Active</span>
                <span className={cn(
                  "px-1.5 py-0.5 rounded-md text-[10px] font-mono leading-none",
                  selectedStatusFilter === "ACTIVE" ? "bg-emerald-500 text-black font-black" : "bg-emerald-500/10 text-emerald-400 border border-emerald-500/20"
                )}>
                  {statusCounts.ACTIVE}
                </span>
              </button>

              {/* Pending Cohort */}
              <button
                type="button"
                onClick={() => setSelectedStatusFilter("PENDING")}
                className={cn(
                  "flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-all border",
                  selectedStatusFilter === "PENDING"
                    ? "bg-amber-500/20 text-amber-400 border-amber-500/60 shadow-[0_0_12px_rgba(245,158,11,0.25)]"
                    : "bg-secondary/40 text-muted-foreground border-border/40 hover:bg-secondary hover:text-amber-400"
                )}
              >
                <span className="w-2 h-2 rounded-full bg-amber-500"></span>
                <span>Pending</span>
                <span className={cn(
                  "px-1.5 py-0.5 rounded-md text-[10px] font-mono leading-none",
                  selectedStatusFilter === "PENDING" ? "bg-amber-500 text-black font-black" : "bg-amber-500/10 text-amber-400 border border-amber-500/20"
                )}>
                  {statusCounts.PENDING}
                </span>
              </button>

              {/* Expired Cohort */}
              <button
                type="button"
                onClick={() => setSelectedStatusFilter("EXPIRED")}
                className={cn(
                  "flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-all border",
                  selectedStatusFilter === "EXPIRED"
                    ? "bg-rose-500/20 text-rose-400 border-rose-500/60 shadow-[0_0_12px_rgba(244,63,94,0.25)]"
                    : "bg-secondary/40 text-muted-foreground border-border/40 hover:bg-secondary hover:text-rose-400"
                )}
              >
                <span className="w-2 h-2 rounded-full bg-rose-500"></span>
                <span>Expired</span>
                <span className={cn(
                  "px-1.5 py-0.5 rounded-md text-[10px] font-mono leading-none",
                  selectedStatusFilter === "EXPIRED" ? "bg-rose-500 text-white font-black" : "bg-rose-500/10 text-rose-400 border border-rose-500/20"
                )}>
                  {statusCounts.EXPIRED}
                </span>
              </button>

              {/* Missing Code Cohort (Super Admin only) */}
              {currentUserAccount?.role === 'SUPER_ADMIN' && (
                <button
                  type="button"
                  onClick={() => setSelectedStatusFilter("MISSING_CODE")}
                  className={cn(
                    "flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-all border",
                    selectedStatusFilter === "MISSING_CODE"
                      ? "bg-amber-500/25 text-amber-700 dark:text-amber-300 border-amber-500/70 shadow-[0_0_12px_rgba(245,158,11,0.3)]"
                      : "bg-secondary/40 text-muted-foreground border-border/40 hover:bg-secondary hover:text-amber-600 dark:hover:text-amber-400"
                  )}
                >
                  <KeyRound className="w-3.5 h-3.5 text-amber-500 dark:text-amber-400" />
                  <span>Missing Code</span>
                  <span className={cn(
                    "px-1.5 py-0.5 rounded-md text-[10px] font-mono leading-none",
                    selectedStatusFilter === "MISSING_CODE" 
                      ? "bg-amber-500 text-black font-black" 
                      : statusCounts.MISSING_CODE > 0 
                        ? "bg-amber-500/20 text-amber-700 dark:text-amber-400 border border-amber-500/30" 
                        : "bg-muted text-muted-foreground"
                  )}>
                    {statusCounts.MISSING_CODE}
                  </span>
                </button>
              )}
            </div>

            {selectedStatusFilter !== "ALL" && (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setSelectedStatusFilter("ALL")}
                className="h-7 text-xs text-muted-foreground hover:text-foreground gap-1 px-2.5"
              >
                <X className="w-3.5 h-3.5" />
                Reset filter
              </Button>
            )}
          </div>

          {/* Missing Code Alert & Direct 1-Click Run Action (Super Admin only) */}
          {currentUserAccount?.role === 'SUPER_ADMIN' && usersNeedingUserCode.length > 0 && (
            <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3.5 p-4 rounded-lg bg-amber-500/10 border border-amber-500/30 text-amber-900 dark:text-amber-200">
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-md bg-amber-500/15 border border-amber-500/30 flex items-center justify-center shrink-0">
                  <KeyRound className="w-4 h-4 text-amber-700 dark:text-amber-300" />
                </div>
                <div className="space-y-0.5">
                  <p className="font-medium text-sm">
                    {usersNeedingUserCode.length} user{usersNeedingUserCode.length === 1 ? '' : 's'} missing a 4-digit login code
                  </p>
                  <p className="text-xs text-amber-800/90 dark:text-amber-200/80">
                    TV / App login ke liye sabhi users ko 4-digit code (e.g. A9H4) chahiye.
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2.5 w-full sm:w-auto shrink-0">
                <Button
                  type="button"
                  onClick={handleBatchAssignUserCodes}
                  disabled={isBatchGenerating}
                  className="w-full sm:w-auto text-xs h-9 px-4 font-medium gap-1.5"
                >
                  {isBatchGenerating ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      Generating...
                    </>
                  ) : (
                    <>
                      <KeyRound className="w-3.5 h-3.5" />
                      Assign codes ({usersNeedingUserCode.length})
                    </>
                  )}
                </Button>
              </div>
            </div>
          )}
        </div>

        <div className="border border-border/40 rounded-xl bg-card overflow-hidden shadow-xl">
          <Table>
            <TableHeader className="bg-secondary/30">
              <TableRow>
                <TableHead>User Profile</TableHead>
                <TableHead>Hierarchy</TableHead>
                <TableHead>Identifiers & Codes</TableHead>
                <TableHead>
                  <div className="flex items-center gap-1.5">
                    <span>Status</span>
                    <Select value={selectedStatusFilter} onValueChange={setSelectedStatusFilter}>
                      <SelectTrigger className="h-6 px-1.5 py-0 border-0 bg-secondary/50 hover:bg-secondary text-[10px] font-bold text-muted-foreground hover:text-foreground focus:ring-0 shadow-none gap-1 w-auto rounded">
                        <Filter className={cn("w-3 h-3", selectedStatusFilter !== 'ALL' ? "text-primary" : "text-muted-foreground/60")} />
                        <span className="hidden sm:inline font-mono">
                          {selectedStatusFilter === 'ALL' ? 'All' : selectedStatusFilter === 'MISSING_CODE' ? 'Missing Code' : selectedStatusFilter}
                        </span>
                      </SelectTrigger>
                      <SelectContent align="start">
                        <SelectItem value="ALL">All ({statusCounts.ALL})</SelectItem>
                        <SelectItem value="ACTIVE">Active ({statusCounts.ACTIVE})</SelectItem>
                        <SelectItem value="PENDING">Pending ({statusCounts.PENDING})</SelectItem>
                        <SelectItem value="EXPIRED">Expired ({statusCounts.EXPIRED})</SelectItem>
                        {currentUserAccount?.role === 'SUPER_ADMIN' && (
                          <SelectItem value="MISSING_CODE">Missing Code ({statusCounts.MISSING_CODE})</SelectItem>
                        )}
                      </SelectContent>
                    </Select>
                  </div>
                </TableHead>
                <TableHead>Subscription</TableHead>
                <TableHead className="text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {isDataLoading ? (
                <TableRow><TableCell colSpan={6} className="text-center py-8"><Loader2 className="w-8 h-8 animate-spin mx-auto text-primary" /></TableCell></TableRow>
              ) : filteredUsers.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={6} className="text-center py-12">
                    <div className="flex flex-col items-center justify-center gap-2">
                      <p className="text-muted-foreground font-bold opacity-60 uppercase text-xs tracking-wider">
                        {selectedStatusFilter === 'MISSING_CODE'
                          ? "Sabhi users ka 4-digit User Code already added hai!"
                          : selectedStatusFilter !== 'ALL' 
                          ? `No users found with status "${selectedStatusFilter}"`
                          : "No matching users"}
                      </p>
                      {selectedStatusFilter !== 'ALL' && (
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => setSelectedStatusFilter("ALL")}
                          className="text-xs h-7 gap-1.5 border-border/60 hover:bg-secondary"
                        >
                          <X className="w-3 h-3" /> Show All Statuses ({statusCounts.ALL})
                        </Button>
                      )}
                    </div>
                  </TableCell>
                </TableRow>
              ) : filteredUsers.map((user) => (
                <TableRow key={user.id} className="hover:bg-secondary/5 transition-colors">
                  <TableCell>
                    <div className="font-bold">{(user.name || "Unknown")}</div>
                    <div className="text-[10px] text-muted-foreground font-mono uppercase">ID: {(user.partnerCode || "N/A")}</div>
                  </TableCell>
                  <TableCell>
                    <div className="flex flex-col gap-0.5">
                       <div className="flex items-center gap-1.5 text-[10px] font-bold text-amber-500 uppercase">
                        <GitBranch className="w-3 h-3 text-amber-500/40" />
                        ADM: {user.adminPartnerCode || "DIRECT"}
                      </div>
                      <div className="text-[9px] text-muted-foreground font-mono flex items-center gap-1">
                        <UserCircle className="w-2.5 h-2.5" />
                        RES: {user.resellerName || "N/A"}
                      </div>
                    </div>
                  </TableCell>
                  <TableCell>
                    <div className="space-y-1.5 py-0.5">
                      <div className="flex items-center gap-1.5">
                        <span className="text-[9px] font-bold uppercase text-muted-foreground w-12">MAC:</span>
                        <span className="font-mono text-[11px] text-foreground font-semibold select-text">{user.macAddress}</span>
                        <button
                          type="button"
                          onClick={(e) => { 
                            e.stopPropagation(); 
                            navigator.clipboard.writeText(user.macAddress); 
                            toast({ title: "MAC Copied", description: `${user.macAddress} copied to clipboard.` }); 
                          }}
                          title="Copy MAC Address"
                          className="text-muted-foreground/60 hover:text-foreground transition-colors p-0.5"
                        >
                          <Copy className="w-2.5 h-2.5" />
                        </button>
                      </div>

                      {/* 4-Digit User Code */}
                      <div className="flex items-center gap-1.5">
                        <span className="text-[9px] font-bold uppercase text-emerald-700 dark:text-primary w-12 flex items-center gap-0.5">
                          <KeyRound className="w-2.5 h-2.5" /> CODE:
                        </span>
                        {user.userCode ? (
                          <div className="inline-flex items-center gap-1.5 bg-secondary border border-border px-2 py-0.5 rounded text-xs font-mono font-semibold text-foreground">
                            <span className="select-text tracking-wider">{user.userCode}</span>
                            <button
                              type="button"
                              onClick={(e) => { e.stopPropagation(); handleCopyUserCode(user.userCode!, user.id); }}
                              title="Copy 4-Digit User Code"
                              className="text-muted-foreground hover:text-foreground transition-colors"
                            >
                              {copiedCodeId === user.id ? <Check className="w-3 h-3 text-emerald-600 dark:text-emerald-400" /> : <Copy className="w-3 h-3" />}
                            </button>
                          </div>
                        ) : (
                          <div className="inline-flex items-center gap-1.5 flex-wrap">
                            <span className="text-[11px] text-amber-700 dark:text-amber-400 font-medium font-mono">
                              Missing
                            </span>
                            {currentUserAccount?.role === 'SUPER_ADMIN' && (
                              <>
                                <button
                                  type="button"
                                  onClick={(e) => { e.stopPropagation(); handleQuickGenerateSingle(user); }}
                                  title="Generate code for this user now"
                                  className="text-[11px] font-medium px-2 py-0.5 rounded bg-primary text-primary-foreground hover:bg-primary/90 transition-colors"
                                >
                                  Add code
                                </button>
                                <button
                                  type="button"
                                  onClick={(e) => { e.stopPropagation(); handleBatchAssignUserCodes(); }}
                                  title="Run and add code for all users at once"
                                  className="text-[9px] font-semibold text-muted-foreground hover:text-amber-600 dark:hover:text-amber-300 underline underline-offset-2"
                                >
                                  (Run All)
                                </button>
                              </>
                            )}
                          </div>
                        )}
                      </div>

                      {/* App Verify Code */}
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="text-[9px] font-bold uppercase text-sky-700 dark:text-sky-400 w-12 flex items-center gap-0.5">
                          <ShieldCheck className="w-2.5 h-2.5" /> APP:
                        </span>
                        {user.verifyCode && user.verifyCode.trim() !== "" ? (
                          <div className="inline-flex items-center gap-1.5 flex-wrap">
                            <span className="inline-flex items-center gap-1 bg-sky-500/10 border border-sky-600/30 dark:border-sky-500/30 px-1.5 py-0.5 rounded text-[10px] font-mono font-bold text-sky-700 dark:text-sky-400 select-text">
                              {user.verifyCode}
                            </span>
                            <button
                              type="button"
                              disabled={clearingVerifyId === user.id}
                              onClick={(e) => handleClearVerifyCode(user, e)}
                              title="Clear App Verify Code (Unlink Device)"
                              className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[9px] font-bold uppercase bg-rose-500/10 hover:bg-rose-600 hover:text-white text-rose-600 dark:text-rose-400 border border-rose-500/30 transition-all"
                            >
                              {clearingVerifyId === user.id ? (
                                <Loader2 className="w-2.5 h-2.5 animate-spin" />
                              ) : (
                                <RotateCcw className="w-2.5 h-2.5" />
                              )}
                              Clear
                            </button>
                          </div>
                        ) : (
                          <span className="text-[9px] text-muted-foreground italic font-mono bg-secondary/40 px-1.5 py-0.5 rounded border border-border/40">
                            Blank (Waiting App)
                          </span>
                        )}
                      </div>

                      {currentUserAccount?.role === 'SUPER_ADMIN' && user.stbId && (
                        <div className="flex items-center gap-1.5">
                          <span className="text-[9px] font-bold uppercase text-amber-600 dark:text-amber-500 w-12">STB:</span>
                          <span className="font-mono text-[10px] font-bold text-amber-700 dark:text-amber-300">{user.stbId}</span>
                        </div>
                      )}
                    </div>
                  </TableCell>
                  <TableCell>
                    <span className={cn(
                      "px-2 py-0.5 rounded-full text-[10px] font-bold uppercase border",
                      user.status === 'ACTIVE' ? "bg-emerald-500/10 text-emerald-500 border-emerald-500/20" :
                      user.status === 'EXPIRED' ? "bg-rose-500/10 text-rose-500 border-rose-500/20" :
                      "bg-amber-500/10 text-amber-500 border-amber-500/20"
                    )}>
                      {user.status}
                    </span>
                  </TableCell>
                  <TableCell>
                    {(() => {
                      const matchedPkg = packages.find(p => p.id === user.packageId);
                      const userHasOtt = Boolean(user.ottIncluded ?? matchedPkg?.ottIncluded);
                      return (
                        <div>
                          <div className="text-sm font-bold">{user.expiryDate || "Pending"}</div>
                          <div className="flex items-center gap-1.5 flex-wrap mt-0.5">
                            <span className="text-[10px] text-muted-foreground uppercase">{user.packageName}</span>
                            {userHasOtt && (
                              <span className="text-[11px] font-medium text-foreground">
                                · OTT
                              </span>
                            )}
                          </div>
                        </div>
                      );
                    })()}
                  </TableCell>
                  <TableCell className="text-right">
                    <Button variant="ghost" size="icon" onClick={() => { setCurrentUser(user); setIsActionOpen(true); }}>
                      <MoreHorizontal className="w-4 h-4" />
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>

        <Dialog open={isActionOpen} onOpenChange={setIsActionOpen}>
          <DialogContent className="sm:max-w-md p-0 overflow-hidden bg-card">
            <div className="p-8 text-center space-y-6">
              <div className="w-16 h-16 bg-primary/10 rounded-2xl flex items-center justify-center mx-auto border border-primary/20">
                <UserCircle className="text-primary w-8 h-8" />
              </div>
              <div>
                <h3 className="text-lg font-bold">{currentUser?.name}</h3>
                <div className="flex flex-col gap-1.5 mt-2">
                  <p className="text-xs text-muted-foreground font-mono uppercase">{currentUser?.macAddress}</p>
                  
                  {currentUser?.userCode && (
                    <div className="flex items-center justify-center gap-2 mt-1">
                      <span className="text-[10px] text-muted-foreground uppercase font-bold">User Code:</span>
                      <span className="font-mono text-base font-semibold text-foreground bg-secondary border border-border px-2.5 py-0.5 rounded select-text">
                        {currentUser.userCode}
                      </span>
                      <button
                        type="button"
                        onClick={() => handleCopyUserCode(currentUser.userCode!, currentUser.id)}
                        className="text-muted-foreground hover:text-foreground p-1"
                        title="Copy Code"
                      >
                        {copiedCodeId === currentUser.id ? <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                      </button>
                    </div>
                  )}

                  <div className="flex items-center justify-center gap-2 text-xs flex-wrap">
                    <span className="text-[10px] text-muted-foreground uppercase font-bold">Verify Code:</span>
                    <span className="font-mono font-bold text-sky-700 dark:text-sky-400 select-text">
                      {currentUser?.verifyCode && currentUser.verifyCode.trim() !== "" 
                        ? currentUser.verifyCode 
                        : "Blank (Waiting for App)"}
                    </span>
                    {currentUser?.verifyCode && currentUser.verifyCode.trim() !== "" && (
                      <button
                        type="button"
                        disabled={clearingVerifyId === currentUser.id}
                        onClick={() => handleClearVerifyCode(currentUser)}
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-bold uppercase bg-rose-500/10 hover:bg-rose-600 hover:text-white text-rose-600 dark:text-rose-400 border border-rose-500/30 transition-all"
                        title="Clear App Verify Code"
                      >
                        {clearingVerifyId === currentUser.id ? (
                          <Loader2 className="w-3 h-3 animate-spin" />
                        ) : (
                          <RotateCcw className="w-3 h-3" />
                        )}
                        Clear
                      </button>
                    )}
                  </div>

                  {currentUserAccount?.role === 'SUPER_ADMIN' && currentUser?.stbId && (
                    <p className="text-[10px] text-amber-600 dark:text-amber-500 font-bold uppercase tracking-widest">STB: {currentUser.stbId}</p>
                  )}
                </div>
              </div>
              <div className="grid grid-cols-1 gap-3">
                <Button 
                  onClick={() => setIsRechargeOpen(true)} 
                  className="gap-2 bg-emerald-600 hover:bg-emerald-700 text-white h-12"
                  disabled={currentUser?.status === 'ACTIVE' || isRecharging}
                >
                  {isRecharging ? <Loader2 className="w-4 h-4 animate-spin" /> : <Zap className="w-4 h-4" />}
                  {currentUser?.status === 'ACTIVE' ? "Subscription Active" : (isRecharging ? "Processing..." : "Recharge Now")}
                </Button>
                {currentUser?.verifyCode && currentUser.verifyCode.trim() !== "" && (
                  <Button
                    type="button"
                    variant="outline"
                    disabled={clearingVerifyId === currentUser.id}
                    onClick={() => handleClearVerifyCode(currentUser)}
                    className="h-11 gap-2 border-rose-500/40 text-rose-600 dark:text-rose-400 hover:bg-rose-500/10"
                  >
                    {clearingVerifyId === currentUser.id ? <Loader2 className="w-4 h-4 animate-spin" /> : <RotateCcw className="w-4 h-4" />}
                    Clear App Verify Code
                  </Button>
                )}
                <Button variant="outline" onClick={() => openEdit(currentUser!)} className="h-12">Edit Profile</Button>
                {currentUserAccount?.role === 'SUPER_ADMIN' && (
                  <Button variant="destructive" onClick={() => setIsDeleteConfirmOpen(true)} className="h-12">Terminate User</Button>
                )}
              </div>
            </div>
          </DialogContent>
        </Dialog>

        <Dialog open={isEditOpen} onOpenChange={setIsEditOpen}>
          <DialogContent className="sm:max-w-md">
            <DialogHeader><DialogTitle>Edit Customer Profile & Codes</DialogTitle></DialogHeader>
            <div className="space-y-4 py-4">
              <div className="space-y-2">
                <label className="text-xs font-bold uppercase text-muted-foreground">Name</label>
                <Input value={formName} onChange={(e) => setFormName(e.target.value)} />
              </div>

              {/* 4-Digit User Code */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-bold uppercase text-emerald-700 dark:text-primary flex items-center gap-1.5">
                    <KeyRound className="w-3.5 h-3.5" /> 4-Digit User Code
                  </label>
                  {currentUserAccount?.role === 'SUPER_ADMIN' && (
                    <button
                      type="button"
                      onClick={() => {
                        const existingCodes = new Set<string>(users.filter(u => u.id !== currentUser?.id).map(u => u.userCode?.toUpperCase()).filter(Boolean) as string[]);
                        setFormUserCode(generate4DigitUserCode(existingCodes));
                      }}
                      className="text-[11px] text-muted-foreground hover:text-primary flex items-center gap-1 font-semibold"
                    >
                      <RefreshCw className="w-3 h-3" /> Regenerate
                    </button>
                  )}
                </div>
                <Input 
                  value={formUserCode} 
                  readOnly={currentUserAccount?.role !== 'SUPER_ADMIN'}
                  onChange={(e) => {
                    if (currentUserAccount?.role === 'SUPER_ADMIN') {
                      setFormUserCode(e.target.value.toUpperCase().slice(0, 4));
                    }
                  }} 
                  placeholder="e.g. A9H4" 
                  maxLength={4}
                  className={cn(
                    "font-mono uppercase font-semibold text-base tracking-widest text-foreground bg-secondary border-border",
                    currentUserAccount?.role !== 'SUPER_ADMIN' && "cursor-default opacity-90"
                  )} 
                />
              </div>

              {/* App Verify Code */}
              <div className="space-y-2">
                <label className="text-xs font-bold uppercase text-sky-700 dark:text-sky-400 flex items-center gap-1.5">
                  <ShieldCheck className="w-3.5 h-3.5" /> App Verify Code
                </label>
                <div className="flex gap-2">
                  <Input 
                    value={formVerifyCode} 
                    onChange={(e) => setFormVerifyCode(e.target.value)} 
                    placeholder="Blank (Unlinked) or App Code" 
                    className="font-mono text-xs"
                  />
                  {formVerifyCode && (
                    <Button 
                      type="button" 
                      variant="outline" 
                      size="sm" 
                      onClick={() => setFormVerifyCode("")}
                      className="text-xs shrink-0 border-rose-500/40 text-rose-600 dark:text-rose-400 hover:bg-rose-500/10"
                    >
                      Clear
                    </Button>
                  )}
                </div>
                <p className="text-[11px] text-muted-foreground">
                  Supplied by TV/client app upon connection. Clear this if customer needs to re-link device.
                </p>
              </div>
              {currentUserAccount?.role === 'SUPER_ADMIN' && (
                <>
                  <div className="space-y-2">
                    <label className="text-xs font-bold uppercase text-amber-500 flex items-center gap-2">
                      <Monitor className="w-3 h-3" /> STB ID (Set-Top Box Identifier)
                    </label>
                    <Input 
                      value={formStbId} 
                      onChange={(e) => setFormStbId(e.target.value)} 
                      placeholder="Enter STB Serial or ID"
                      className="bg-secondary/20 border-amber-500/20 font-bold"
                    />
                  </div>
                  <div className="space-y-2">
                    <label className="text-xs font-bold uppercase text-muted-foreground">Admin Status Override</label>
                    <Select value={formStatus} onValueChange={(val: any) => setFormStatus(val)}>
                      <SelectTrigger><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="PENDING">PENDING</SelectItem>
                        <SelectItem value="ACTIVE">ACTIVE</SelectItem>
                        <SelectItem value="EXPIRED">EXPIRED</SelectItem>
                        <SelectItem value="DENIED">DENIED</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                </>
              )}
            </div>
            <DialogFooter><Button onClick={handleUpdateUser} className="w-full">Save Changes</Button></DialogFooter>
          </DialogContent>
        </Dialog>

        <Dialog open={isRechargeOpen} onOpenChange={setIsRechargeOpen}>
          <DialogContent className="sm:max-w-lg max-h-[85vh] overflow-y-auto">
            <DialogHeader><DialogTitle>Select Package</DialogTitle></DialogHeader>
            <div className="grid grid-cols-1 gap-3 py-4">
              {packages.map(pkg => {
                const isAllowed =
                  currentUserAccount?.role === 'SUPER_ADMIN' ||
                  Object.prototype.hasOwnProperty.call(currentUserAccount?.packagePricing || {}, pkg.id);
                if (!isAllowed) return null;
                const pkgPrice = Number(currentUserAccount?.packagePricing?.[pkg.id] ?? pkg.price ?? 0);
                const hasOtt = Boolean(pkg.ottIncluded);
                const ottPrice = hasOtt
                  ? Number(currentUserAccount?.ottPricing?.[pkg.id] ?? pkg.ottPrice ?? 0)
                  : 0;
                const totalPrice = pkgPrice + ottPrice;

                return (
                  <button 
                    key={pkg.id} 
                    disabled={isRecharging}
                    onClick={() => handleRecharge(pkg)}
                    className={cn(
                      "flex items-center justify-between gap-3 p-4 border rounded-xl transition-all text-left relative",
                      hasOtt
                        ? "border-primary/40 bg-primary/5 hover:border-primary/70"
                        : "border-border hover:bg-secondary/50",
                      isRecharging && "opacity-50 cursor-not-allowed"
                    )}
                  >
                    <div className="space-y-1 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <p className="font-medium text-foreground">{pkg.name}</p>
                        {hasOtt ? (
                          <span className="text-xs text-primary font-medium">
                            · OTT included
                          </span>
                        ) : (
                          <span className="inline-flex items-center px-1.5 py-0.5 rounded-full text-[9px] font-bold uppercase bg-secondary text-muted-foreground border border-border/50">
                            OTT: NO
                          </span>
                        )}
                      </div>
                      <p className="text-[10px] text-muted-foreground uppercase">{pkg.validityDays} Days</p>
                      {hasOtt && (
                        <p className="text-[10px] font-mono text-amber-700 dark:text-amber-300 flex items-center gap-1.5 flex-wrap">
                          <Tv className="w-3 h-3 shrink-0" />
                          <span>Pkg: ${pkgPrice.toFixed(2)} + OTT: ${ottPrice.toFixed(2)}</span>
                        </p>
                      )}
                    </div>
                    <div className="text-right shrink-0">
                      <p className="font-bold text-lg text-emerald-600 dark:text-emerald-400">${totalPrice.toFixed(2)}</p>
                      {hasOtt && (
                        <p className="text-[9px] font-bold uppercase text-amber-700 dark:text-amber-300">Total w/ OTT</p>
                      )}
                    </div>
                    {isRecharging && <Loader2 className="absolute right-4 w-4 h-4 animate-spin" />}
                  </button>
                );
              })}
            </div>
          </DialogContent>
        </Dialog>

        <Dialog open={isAddOpen} onOpenChange={setIsAddOpen}>
          <DialogContent className="sm:max-w-md">
            <DialogHeader><DialogTitle>Add New Customer</DialogTitle></DialogHeader>
            <div className="space-y-4 py-4">
              {isAdminOrSub && myResellers.length > 0 && (
                <div className="space-y-2">
                  <label className="text-xs font-bold uppercase text-muted-foreground">Assign To Reseller</label>
                  <Select value={formResellerId} onValueChange={setFormResellerId}>
                    <SelectTrigger className="bg-secondary/20">
                      <SelectValue placeholder="Select Reseller" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="DIRECT">Direct (My Admin Account - {currentUserAccount?.partnerCode})</SelectItem>
                      {myResellers.map(r => (
                        <SelectItem key={r.id} value={r.id}>
                          {r.name} ({r.partnerCode})
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              )}

              <div className="space-y-2">
                <label className="text-xs font-bold uppercase text-muted-foreground">Customer Name</label>
                <Input value={formName} onChange={(e) => setFormName(e.target.value)} placeholder="e.g. John Doe" />
              </div>
              <div className="space-y-2">
                <label className="text-xs font-bold uppercase text-muted-foreground">MAC Address</label>
                <Input value={formMac} onChange={(e) => setFormMac(e.target.value)} placeholder="00:00:00:00:00:00" className="font-mono uppercase" />
              </div>

              {/* 4-Digit User Code */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-bold uppercase text-emerald-700 dark:text-primary flex items-center gap-1.5">
                    <KeyRound className="w-3.5 h-3.5" /> 4-Digit User Code
                  </label>
                  {currentUserAccount?.role === 'SUPER_ADMIN' && (
                    <button
                      type="button"
                      onClick={() => {
                        const existingCodes = new Set<string>(users.map(u => u.userCode?.toUpperCase()).filter(Boolean) as string[]);
                        setFormUserCode(generate4DigitUserCode(existingCodes));
                      }}
                      className="text-[11px] text-muted-foreground hover:text-primary flex items-center gap-1 font-semibold"
                    >
                      <RefreshCw className="w-3 h-3" /> Regenerate
                    </button>
                  )}
                </div>
                <Input 
                  value={formUserCode} 
                  readOnly={currentUserAccount?.role !== 'SUPER_ADMIN'}
                  onChange={(e) => {
                    if (currentUserAccount?.role === 'SUPER_ADMIN') {
                      setFormUserCode(e.target.value.toUpperCase().slice(0, 4));
                    }
                  }} 
                  placeholder="e.g. A9H4" 
                  maxLength={4}
                  className={cn(
                    "font-mono uppercase font-semibold text-lg tracking-widest text-foreground bg-secondary border-border",
                    currentUserAccount?.role !== 'SUPER_ADMIN' && "cursor-default opacity-90"
                  )} 
                />
                <p className="text-[11px] text-muted-foreground">
                  Unique 4-character code automatically assigned for customer authentication.
                </p>
              </div>

              {/* App Verify Code */}
              <div className="space-y-1.5">
                <label className="text-xs font-bold uppercase text-sky-700 dark:text-sky-400 flex items-center gap-1.5">
                  <ShieldCheck className="w-3.5 h-3.5" /> App Verify Code
                </label>
                <Input 
                  value="" 
                  disabled 
                  placeholder="Blank (Filled automatically by TV/Mobile App)" 
                  className="font-mono text-xs bg-secondary/20 text-muted-foreground cursor-not-allowed border-dashed"
                />
                <p className="text-[11px] text-muted-foreground">
                  Starts blank. When customer connects their TV/client app, the app fills this code automatically.
                </p>
              </div>

              <div className="pt-2 flex items-center justify-between text-xs text-muted-foreground border-t border-border/40">
                <span>Initial Status:</span>
                <span className="font-bold text-amber-500 uppercase">PENDING</span>
              </div>
            </div>
            <DialogFooter>
              <Button onClick={() => handleAddUser()} disabled={isSubmittingUser} className="w-full font-bold">
                {isSubmittingUser ? <Loader2 className="w-4 h-4 animate-spin" /> : "Create Request (Status: PENDING)"}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        {currentUserAccount?.role === 'SUPER_ADMIN' && (
          <Dialog open={isBatchConfirmOpen} onOpenChange={setIsBatchConfirmOpen}>
            <DialogContent className="sm:max-w-md">
              <DialogHeader>
                <DialogTitle className="flex items-center gap-2 text-base font-semibold">
                  <KeyRound className="w-4 h-4 text-primary" />
                  Auto-assign 4-digit user codes
                </DialogTitle>
              </DialogHeader>
              <div className="space-y-3 py-3 text-sm">
                <p className="text-muted-foreground">
                  Automatically generate unique 4-character codes (e.g. <span className="font-mono text-foreground font-medium">A9H4</span>) for all users who do not yet have one.
                </p>
                <div className="p-3.5 rounded-md bg-secondary/50 border border-border space-y-2 text-xs">
                  <div className="flex justify-between items-center">
                    <span className="text-muted-foreground">Total customer accounts</span>
                    <span className="font-mono font-semibold text-foreground">{users.length}</span>
                  </div>
                  <div className="flex justify-between items-center">
                    <span className="text-muted-foreground">Missing user code</span>
                    <span className="font-mono font-semibold text-amber-700 dark:text-amber-400">
                      {usersNeedingUserCode.length} users
                    </span>
                  </div>
                  <div className="flex justify-between items-center">
                    <span className="text-muted-foreground">App verify code</span>
                    <span className="font-mono text-muted-foreground">Kept blank (filled by app)</span>
                  </div>
                </div>
                {usersNeedingUserCode.length === 0 && (
                  <p className="text-xs text-emerald-700 dark:text-emerald-400 font-medium flex items-center gap-1.5">
                    <Check className="w-4 h-4" /> All users already have a unique 4-digit user code assigned.
                  </p>
                )}
              </div>
              <DialogFooter className="gap-2">
                <Button variant="outline" onClick={() => setIsBatchConfirmOpen(false)} disabled={isBatchGenerating}>
                  Cancel
                </Button>
                <Button
                  onClick={handleBatchAssignUserCodes}
                  disabled={isBatchGenerating || usersNeedingUserCode.length === 0}
                  className="gap-1.5 font-medium"
                >
                  {isBatchGenerating ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      Generating...
                    </>
                  ) : (
                    <>
                      <KeyRound className="w-3.5 h-3.5" />
                      Assign to {usersNeedingUserCode.length} users
                    </>
                  )}
                </Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>
        )}

        <Dialog open={isDeleteConfirmOpen} onOpenChange={setIsDeleteConfirmOpen}>
          <DialogContent className="sm:max-sm">
            <DialogHeader><DialogTitle>Confirm Deletion</DialogTitle></DialogHeader>
            <p className="text-sm text-muted-foreground">This will permanently remove the user.</p>
            <DialogFooter className="gap-2">
              <Button variant="outline" onClick={() => setIsDeleteConfirmOpen(false)}>Cancel</Button>
              <Button variant="destructive" onClick={handleDeleteUser}>Delete</Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </div>
    </Shell>
  );
}
