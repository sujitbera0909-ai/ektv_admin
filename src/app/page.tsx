"use client";

import { useEffect, useState, useMemo } from "react";
import Link from "next/link";
import { Shell } from "@/components/layout/Shell";
import {
  Users, Users2, Copy, Check,
  RotateCcw, Loader2, ArrowRight,
  Smartphone, Megaphone, Settings, UserPlus, Tv
} from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { db } from "@/lib/firebase";
import { collection, onSnapshot, query, where, doc, updateDoc } from "firebase/firestore";
import { User, Package } from "@/types";
import { useAuth } from "@/hooks/use-auth";
import { useToast } from "@/hooks/use-toast";
import { cn } from "@/lib/utils";
import {
  ResponsiveContainer, AreaChart, Area, XAxis, YAxis, CartesianGrid, Tooltip
} from "recharts";

function formatActivityTime(ts: any): string {
  if (!ts) return "Just now";
  const seconds = ts?.seconds;
  if (!seconds) return "Recent";
  const date = new Date(seconds * 1000);
  const now = new Date();
  const isToday =
    date.getDate() === now.getDate() &&
    date.getMonth() === now.getMonth() &&
    date.getFullYear() === now.getFullYear();

  const timeStr = date.toLocaleTimeString("en-US", {
    hour: "2-digit",
    minute: "2-digit",
  });
  if (isToday) return `Today, ${timeStr}`;
  return date.toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

export default function DashboardPage() {
  const { user: currentUser, isAuthenticated } = useAuth();
  const { toast } = useToast();
  const [copiedCodeId, setCopiedCodeId] = useState<string | null>(null);
  const [copiedPartner, setCopiedPartner] = useState(false);
  const [clearingVerifyId, setClearingVerifyId] = useState<string | null>(null);
  const [scopedUsersList, setScopedUsersList] = useState<User[]>([]);
  const [packages, setPackages] = useState<Package[]>([]);
  const [totalDownstream, setTotalDownstream] = useState(0);

  useEffect(() => {
    if (!currentUser || !isAuthenticated) return;

    const usersRef = collection(db, "users");
    const adminsRef = collection(db, "admins");
    let unsubUsers = () => {};
    let unsubAdmins = () => {};

    const unsubPkgs = onSnapshot(collection(db, "packages"), (snap) => {
      setPackages(snap.docs.map(d => ({ id: d.id, ...d.data() } as Package)));
    });

    if (currentUser.role === 'SUPER_ADMIN') {
      unsubUsers = onSnapshot(query(usersRef), (snap) => {
        setScopedUsersList(snap.docs.map(d => ({ id: d.id, ...d.data() } as User)));
      }, (err) => console.error("Dashboard error:", err));

      const aQuery = query(adminsRef, where("role", "in", ["ADMIN", "RESELLER", "SUB_RESELLER"]));
      unsubAdmins = onSnapshot(aQuery, (snap) => {
        setTotalDownstream(snap.docs.length);
      });
    } else if (currentUser.role === 'ADMIN' || currentUser.role === 'SUB_RESELLER') {
      const aQuery = query(adminsRef, where("parentId", "==", currentUser.id));
      unsubAdmins = onSnapshot(aQuery, (snap) => {
        const resellers = snap.docs.map(d => ({ id: d.id, ...d.data() } as any));
        setTotalDownstream(resellers.length);

        const resellerIds = new Set(resellers.map(r => r.id));
        const resellerCodes = new Set(resellers.map(r => r.partnerCode?.toUpperCase()).filter(Boolean));
        const myAdminId = currentUser.id;
        const myAdminCode = currentUser.partnerCode?.toUpperCase();

        if (unsubUsers) unsubUsers();
        unsubUsers = onSnapshot(usersRef, (uSnap) => {
          const allUsers = uSnap.docs.map(d => ({ id: d.id, ...d.data() } as User));
          const adminUsers = allUsers.filter(u => {
            if (u.adminId && u.adminId === myAdminId) return true;
            if (u.adminPartnerCode && myAdminCode && u.adminPartnerCode.toUpperCase() === myAdminCode) return true;
            if (u.resellerId && resellerIds.has(u.resellerId)) return true;
            if (u.partnerCode && resellerCodes.has(u.partnerCode.toUpperCase())) return true;
            if (u.resellerId === myAdminId) return true;
            if (u.partnerCode && myAdminCode && u.partnerCode.toUpperCase() === myAdminCode) return true;
            return false;
          });
          setScopedUsersList(adminUsers);
        });
      });
    } else {
      const myResellerId = currentUser.id;
      const myPartnerCode = currentUser.partnerCode?.toUpperCase();
      unsubUsers = onSnapshot(usersRef, (snap) => {
        const allUsers = snap.docs.map(d => ({ id: d.id, ...d.data() } as User));
        const myUsers = allUsers.filter(u =>
          u.resellerId === myResellerId ||
          (myPartnerCode && u.partnerCode?.toUpperCase() === myPartnerCode)
        );
        setScopedUsersList(myUsers);
      }, (err) => console.error("Dashboard error:", err));
    }

    return () => { unsubUsers(); unsubAdmins(); unsubPkgs(); };
  }, [currentUser, isAuthenticated]);

  const metrics = useMemo(() => {
    const totalUsers = scopedUsersList.length;
    const activeUsers = scopedUsersList.filter(u => u.status === 'ACTIVE').length;
    const expiredUsers = scopedUsersList.filter(u => u.status === 'EXPIRED').length;
    const pendingUsers = scopedUsersList.filter(u => u.status === 'PENDING').length;
    const ottPkgIds = new Set(packages.filter(p => p.ottIncluded).map(p => p.id));
    const ottUsers = scopedUsersList.filter(u => u.ottIncluded || (u.packageId && ottPkgIds.has(u.packageId))).length;
    return { totalUsers, activeUsers, expiredUsers, pendingUsers, ottUsers, totalDownstream };
  }, [scopedUsersList, packages, totalDownstream]);

  const recentUsers = useMemo(() => {
    return [...scopedUsersList]
      .sort((a, b) => (b.createdAt?.seconds || 0) - (a.createdAt?.seconds || 0))
      .slice(0, 6);
  }, [scopedUsersList]);

  const chartData = useMemo(() => {
    const days: { day: string; dateKey: string; count: number; cumulative: number }[] = [];
    const now = new Date();
    for (let i = 6; i >= 0; i--) {
      const d = new Date(now);
      d.setDate(now.getDate() - i);
      const dayLabel = d.toLocaleDateString("en-US", { weekday: "short" });
      const dateKey = d.toISOString().split("T")[0];
      days.push({ day: dayLabel, dateKey, count: 0, cumulative: 0 });
    }

    let priorCount = 0;
    const oldestKey = days[0]?.dateKey;

    scopedUsersList.forEach(u => {
      const secs = u.createdAt?.seconds;
      if (!secs) {
        priorCount++;
        return;
      }
      const dStr = new Date(secs * 1000).toISOString().split("T")[0];
      const bucket = days.find(b => b.dateKey === dStr);
      if (bucket) {
        bucket.count += 1;
      } else if (dStr < oldestKey) {
        priorCount += 1;
      }
    });

    let running = priorCount;
    return days.map(b => {
      running += b.count;
      return {
        day: b.day,
        total: running,
        newUsers: b.count,
      };
    });
  }, [scopedUsersList]);

  const visiblePackages = useMemo(() => {
    if (!currentUser) return [];
    if (currentUser.role === 'SUPER_ADMIN') return packages;
    return packages.filter(p => currentUser.packagePricing?.[p.id] !== undefined);
  }, [packages, currentUser]);

  const handleCopyUserCode = (code: string, userId: string) => {
    if (!code) return;
    navigator.clipboard.writeText(code);
    setCopiedCodeId(userId);
    toast({ title: "User Code Copied", description: `Code ${code} copied to clipboard.` });
    setTimeout(() => setCopiedCodeId(null), 2000);
  };

  const handleCopyPartnerCode = (code: string) => {
    if (!code) return;
    navigator.clipboard.writeText(code);
    setCopiedPartner(true);
    toast({ title: "Identifier Copied", description: `${code} copied to clipboard.` });
    setTimeout(() => setCopiedPartner(false), 2000);
  };

  const handleClearVerifyCode = async (targetUser: User) => {
    setClearingVerifyId(targetUser.id);
    try {
      await updateDoc(doc(db, "users", targetUser.id), { verifyCode: "" });
      toast({
        title: "App Verify Code Cleared",
        description: `${targetUser.name || targetUser.macAddress} verify code cleared.`
      });
    } catch (err: any) {
      toast({
        title: "Clear Failed",
        description: err.message || "Could not clear App Verify Code.",
        variant: "destructive"
      });
    } finally {
      setClearingVerifyId(null);
    }
  };

  const isSuperAdmin = currentUser?.role === 'SUPER_ADMIN';
  const isAdminOrSub = currentUser?.role === 'ADMIN' || currentUser?.role === 'SUB_RESELLER';
  const activeRate = metrics.totalUsers > 0 ? Math.round((metrics.activeUsers / metrics.totalUsers) * 100) : 0;

  const kpiCards = [
    {
      label: "Total users",
      value: metrics.totalUsers,
      detail: `${metrics.ottUsers} with OTT`,
    },
    {
      label: "Active",
      value: metrics.activeUsers,
      detail: `${activeRate}% of total`,
    },
    {
      label: "Expired",
      value: metrics.expiredUsers,
      detail: `${metrics.pendingUsers} pending`,
    },
    isSuperAdmin
      ? {
          label: "Staff accounts",
          value: metrics.totalDownstream,
          detail: "Admins and resellers",
        }
      : {
          label: "Credits balance",
          value: `$${currentUser?.balance?.toFixed(2) || "0.00"}`,
          detail: isAdminOrSub ? `${metrics.totalDownstream} resellers` : `${metrics.ottUsers} OTT users`,
        },
  ];

  const quickActions = [
    { title: "Manage users", href: "/users", icon: Users, desc: "View and renew accounts" },
    { title: "Manage apps", href: "/apps", icon: Smartphone, desc: "APK builds and releases" },
    isSuperAdmin
      ? { title: "Send notice", href: "/notices", icon: Megaphone, desc: "Broadcast announcement" }
      : { title: "Plans & OTT", href: "#ott-packages", icon: Tv, desc: "Compare assigned rates" },
    isSuperAdmin || isAdminOrSub
      ? { title: "Staff & rates", href: "/resellers", icon: Settings, desc: "Manage reseller pricing" }
      : { title: "Add customer", href: "/users", icon: UserPlus, desc: "Create a new line" },
  ];

  const displayRole = currentUser?.role === 'SUB_RESELLER'
    ? 'Admin'
    : (currentUser?.role || 'User').replace('_', ' ').toLowerCase().replace(/\b\w/g, c => c.toUpperCase());

  return (
    <Shell>
      <div className="space-y-6">
        {/* KPI Strip */}
        <div className="grid grid-cols-2 xl:grid-cols-4 border border-border rounded-lg bg-card divide-y xl:divide-y-0 divide-x-0 sm:divide-x divide-border overflow-hidden">
          {kpiCards.map((card, i) => (
            <div
              key={card.label}
              className={cn(
                "p-5",
                i >= 2 && "border-t xl:border-t-0 border-border",
                i === 2 && "sm:border-l-0 xl:border-l"
              )}
            >
              <p className="text-xs font-medium text-muted-foreground">{card.label}</p>
              <p className="text-2xl font-semibold tracking-tight text-foreground font-mono tabular-nums mt-1.5">
                {card.value}
              </p>
              <p className="text-xs text-muted-foreground mt-1">{card.detail}</p>
            </div>
          ))}
        </div>

        {/* Main Row: Recent Accounts + Account Summary */}
        <div className="grid gap-6 grid-cols-1 lg:grid-cols-12 items-start">
          <Card className="lg:col-span-8 border border-border rounded-lg shadow-none bg-card overflow-hidden">
            <CardHeader className="border-b border-border px-5 py-3.5 flex flex-row items-center justify-between gap-2">
              <CardTitle className="text-sm font-semibold text-foreground">
                Recent users
              </CardTitle>
              <Link
                href="/users"
                className="text-xs font-medium text-primary hover:underline inline-flex items-center gap-1 whitespace-nowrap"
              >
                View all
                <ArrowRight className="w-3 h-3" />
              </Link>
            </CardHeader>

            <CardContent className="p-0">
              {recentUsers.length === 0 ? (
                <div className="text-center py-12 px-6 space-y-3">
                  <p className="text-sm text-muted-foreground">No customer accounts added yet.</p>
                  <Link
                    href="/users"
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md bg-primary text-primary-foreground text-xs font-medium hover:bg-primary/90 transition-colors"
                  >
                    Add first user
                  </Link>
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="border-b border-border text-left text-xs font-medium text-muted-foreground">
                        <th className="px-5 py-2.5 font-medium">User</th>
                        <th className="px-3 py-2.5 font-medium">Code</th>
                        <th className="px-3 py-2.5 font-medium hidden sm:table-cell">Status</th>
                        <th className="px-5 py-2.5 font-medium text-right hidden md:table-cell">Added</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {recentUsers.map((user) => {
                        const hasOtt = Boolean(user.ottIncluded ?? packages.find(p => p.id === user.packageId)?.ottIncluded);
                        return (
                          <tr key={user.id} className="hover:bg-secondary/40 transition-colors">
                            <td className="px-5 py-3 min-w-[200px]">
                              <div className="font-medium text-foreground truncate">{user.name}</div>
                              <div className="flex items-center gap-1.5 text-xs text-muted-foreground mt-0.5 flex-wrap">
                                <span className="font-mono">{user.macAddress}</span>
                                <span aria-hidden="true">·</span>
                                <span>{user.resellerName || "Direct"}</span>
                                {hasOtt && (
                                  <>
                                    <span aria-hidden="true">·</span>
                                    <span className="text-foreground font-medium">OTT</span>
                                  </>
                                )}
                              </div>
                            </td>
                            <td className="px-3 py-3 whitespace-nowrap">
                              <div className="flex items-center gap-2">
                                {user.userCode ? (
                                  <button
                                    type="button"
                                    onClick={() => handleCopyUserCode(user.userCode!, user.id)}
                                    title="Copy user code"
                                    className="inline-flex items-center gap-1 font-mono text-xs text-foreground hover:text-primary transition-colors"
                                  >
                                    {user.userCode}
                                    {copiedCodeId === user.id ? (
                                      <Check className="w-3 h-3 text-emerald-600" />
                                    ) : (
                                      <Copy className="w-3 h-3 text-muted-foreground" />
                                    )}
                                  </button>
                                ) : (
                                  <span className="text-xs text-muted-foreground">—</span>
                                )}
                                {user.verifyCode && user.verifyCode.trim() !== "" && (
                                  <button
                                    type="button"
                                    disabled={clearingVerifyId === user.id}
                                    onClick={() => handleClearVerifyCode(user)}
                                    title={`Clear app verify code (${user.verifyCode})`}
                                    className="inline-flex items-center gap-1 text-xs text-destructive hover:underline"
                                  >
                                    {clearingVerifyId === user.id ? (
                                      <Loader2 className="w-3 h-3 animate-spin" />
                                    ) : (
                                      <RotateCcw className="w-3 h-3" />
                                    )}
                                    Reset
                                  </button>
                                )}
                              </div>
                            </td>
                            <td className="px-3 py-3 whitespace-nowrap hidden sm:table-cell">
                              <span
                                className={cn(
                                  "text-xs font-medium",
                                  user.status === 'ACTIVE'
                                    ? "text-emerald-700 dark:text-emerald-400"
                                    : user.status === 'EXPIRED'
                                      ? "text-rose-700 dark:text-rose-400"
                                      : "text-amber-700 dark:text-amber-400"
                                )}
                              >
                                {user.status.charAt(0) + user.status.slice(1).toLowerCase()}
                              </span>
                            </td>
                            <td className="px-5 py-3 text-right text-xs text-muted-foreground font-mono tabular-nums whitespace-nowrap hidden md:table-cell">
                              {formatActivityTime(user.createdAt)}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </CardContent>
          </Card>

          <Card className="lg:col-span-4 border border-border rounded-lg shadow-none bg-card overflow-hidden">
            <CardHeader className="border-b border-border px-5 py-3.5 flex flex-row items-center justify-between gap-2">
              <CardTitle className="text-sm font-semibold text-foreground">
                Account details
              </CardTitle>
              <Link
                href={isSuperAdmin || isAdminOrSub ? "/resellers" : "/users"}
                className="text-xs font-medium text-primary hover:underline whitespace-nowrap"
              >
                Manage
              </Link>
            </CardHeader>

            <CardContent className="p-0 divide-y divide-border">
              <div className="px-5 py-3.5 flex items-center justify-between gap-3">
                <span className="text-xs text-muted-foreground">Role</span>
                <span className="text-sm font-medium text-foreground">{displayRole}</span>
              </div>

              <div className="px-5 py-3.5 flex items-center justify-between gap-3">
                <span className="text-xs text-muted-foreground">Partner code</span>
                <button
                  type="button"
                  onClick={() => handleCopyPartnerCode(currentUser?.partnerCode || "")}
                  className="inline-flex items-center gap-1.5 text-sm font-mono font-medium text-foreground hover:text-primary transition-colors"
                  title="Copy partner code"
                >
                  <span>{currentUser?.partnerCode || "—"}</span>
                  {copiedPartner ? (
                    <Check className="w-3.5 h-3.5 text-emerald-600" />
                  ) : (
                    <Copy className="w-3.5 h-3.5 text-muted-foreground" />
                  )}
                </button>
              </div>

              {currentUser?.parentPartnerCode && (
                <div className="px-5 py-3.5 flex items-center justify-between gap-3">
                  <span className="text-xs text-muted-foreground">Parent account</span>
                  <span className="text-xs font-medium text-foreground text-right">
                    {currentUser.parentName} <span className="font-mono text-muted-foreground">({currentUser.parentPartnerCode})</span>
                  </span>
                </div>
              )}

              <div className="p-4">
                <p className="text-xs font-medium text-muted-foreground mb-2.5">Quick actions</p>
                <div className="grid grid-cols-1 gap-1.5">
                  {quickActions.map((act) => (
                    <Link
                      key={act.title}
                      href={act.href}
                      className="flex items-center gap-3 px-3 py-2 rounded-md border border-border hover:bg-secondary/60 transition-colors"
                    >
                      <act.icon className="w-4 h-4 text-muted-foreground shrink-0" />
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-medium text-foreground leading-tight">{act.title}</p>
                        <p className="text-xs text-muted-foreground leading-tight mt-0.5 truncate">{act.desc}</p>
                      </div>
                      <ArrowRight className="w-3.5 h-3.5 text-muted-foreground shrink-0" />
                    </Link>
                  ))}
                </div>
              </div>
            </CardContent>
          </Card>
        </div>

        {/* User Growth Chart */}
        <Card className="border border-border rounded-lg shadow-none bg-card overflow-hidden">
          <CardHeader className="border-b border-border px-5 py-3.5 flex flex-row items-center justify-between">
            <CardTitle className="text-sm font-semibold text-foreground">
              User growth
            </CardTitle>
            <div className="flex items-center gap-4 text-xs text-muted-foreground">
              <span>Last 7 days</span>
              <span className="hidden sm:inline">·</span>
              <span className="hidden sm:inline font-mono tabular-nums text-foreground font-medium">
                {metrics.totalUsers} total
              </span>
            </div>
          </CardHeader>
          <CardContent className="p-5">
            <div className="h-[220px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={chartData} margin={{ top: 8, right: 8, left: -20, bottom: 0 }}>
                  <defs>
                    <linearGradient id="userGrowthFill" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#1D5FD6" stopOpacity={0.14} />
                      <stop offset="95%" stopColor="#1D5FD6" stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="rgba(148,163,184,0.22)" />
                  <XAxis dataKey="day" tick={{ fontSize: 12, fill: '#64748b' }} axisLine={false} tickLine={false} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 12, fill: '#64748b' }} axisLine={false} tickLine={false} />
                  <Tooltip
                    contentStyle={{
                      borderRadius: '6px',
                      border: '1px solid hsl(var(--border))',
                      backgroundColor: 'hsl(var(--card))',
                      color: 'hsl(var(--foreground))',
                      fontSize: '12px',
                    }}
                  />
                  <Area
                    type="monotone"
                    dataKey="total"
                    name="Cumulative users"
                    stroke="#1D5FD6"
                    strokeWidth={2}
                    fillOpacity={1}
                    fill="url(#userGrowthFill)"
                    dot={false}
                    activeDot={{ r: 4, fill: "#1D5FD6", stroke: "#ffffff", strokeWidth: 2 }}
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          </CardContent>
        </Card>

        {/* Assigned Packages */}
        <Card id="ott-packages" className="border border-border rounded-lg shadow-none bg-card overflow-hidden">
          <CardHeader className="border-b border-border px-5 py-3.5 flex flex-row items-center justify-between gap-2">
            <CardTitle className="text-sm font-semibold text-foreground">
              Packages &amp; OTT rates
            </CardTitle>
            {isSuperAdmin && (
              <Link
                href="/packages"
                className="text-xs font-medium text-primary hover:underline inline-flex items-center gap-1 whitespace-nowrap"
              >
                Manage packages
                <ArrowRight className="w-3 h-3" />
              </Link>
            )}
          </CardHeader>
          <CardContent className="p-0">
            {visiblePackages.length === 0 ? (
              <p className="text-sm text-muted-foreground text-center py-8">
                No packages assigned to your account yet.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-border text-left text-xs font-medium text-muted-foreground">
                      <th className="px-5 py-2.5 font-medium">Package</th>
                      <th className="px-3 py-2.5 font-medium">Validity</th>
                      <th className="px-3 py-2.5 font-medium">OTT</th>
                      <th className="px-3 py-2.5 font-medium text-right">Plan rate</th>
                      <th className="px-5 py-2.5 font-medium text-right">OTT rate</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {visiblePackages.map((pkg) => {
                      const hasOtt = Boolean(pkg.ottIncluded);
                      const myPlanPrice = isSuperAdmin
                        ? Number(pkg.price || 0)
                        : Number(currentUser?.packagePricing?.[pkg.id] ?? pkg.price ?? 0);
                      const myOttPrice = hasOtt
                        ? (isSuperAdmin
                            ? Number(pkg.ottPrice || 0)
                            : Number(currentUser?.ottPricing?.[pkg.id] ?? pkg.ottPrice ?? 0))
                        : 0;

                      return (
                        <tr key={pkg.id} className="hover:bg-secondary/40 transition-colors">
                          <td className="px-5 py-3 font-medium text-foreground">{pkg.name}</td>
                          <td className="px-3 py-3 text-xs text-muted-foreground tabular-nums whitespace-nowrap">
                            {pkg.validityDays} days
                          </td>
                          <td className="px-3 py-3 text-xs whitespace-nowrap">
                            <span className={hasOtt ? "text-foreground font-medium" : "text-muted-foreground"}>
                              {hasOtt ? "Included" : "Not included"}
                            </span>
                          </td>
                          <td className="px-3 py-3 text-right font-mono tabular-nums text-foreground whitespace-nowrap">
                            ${myPlanPrice.toFixed(2)}
                          </td>
                          <td className="px-5 py-3 text-right font-mono tabular-nums whitespace-nowrap text-muted-foreground">
                            {hasOtt ? <span className="text-foreground">${myOttPrice.toFixed(2)}</span> : "—"}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </Shell>
  );
}
