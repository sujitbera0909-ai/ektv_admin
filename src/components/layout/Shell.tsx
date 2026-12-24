"use client";

import { useEffect, useState, useRef } from "react";
import { useRouter, usePathname } from "next/navigation";
import { useAuth } from "@/hooks/use-auth";
import {
  LayoutDashboard, Users, Box, Tv, ListTree, LogOut,
  Users2, Wallet, UserCircle, PlaySquare, History,
  Smartphone, Bell
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Sidebar, SidebarContent, SidebarFooter, SidebarHeader, SidebarMenu,
  SidebarMenuButton, SidebarMenuItem, SidebarProvider, SidebarTrigger,
  SidebarGroup, SidebarGroupLabel
} from "@/components/ui/sidebar";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter
} from "@/components/ui/dialog";
import Link from "next/link";
import { cn } from "@/lib/utils";
import { PlaceHolderImages } from "@/lib/placeholder-images";
import { db } from "@/lib/firebase";
import { collection, query, where, onSnapshot } from "firebase/firestore";
import { NoticeRecord } from "@/types";
import { TextHoverEffect } from "@/components/effects/TextHoverEffect";
import { useUserCodeAutoHealer } from "@/hooks/use-user-code-auto-healer";
import { ThemeToggle } from "@/components/theme/ThemeToggle";

const superAdminNav = [
  { name: "Dashboard", href: "/", icon: LayoutDashboard },
  { name: "Staff", href: "/resellers", icon: Users2 },
  { name: "Users", href: "/users", icon: Users },
  { name: "Notices", href: "/notices", icon: Bell },
  { name: "Apps", href: "/apps", icon: Smartphone },
  { name: "History", href: "/history", icon: History },
  { name: "Playlists", href: "/playlists", icon: PlaySquare },
  { name: "Packages", href: "/packages", icon: Box },
  { name: "Channels", href: "/channels", icon: Tv },
  { name: "Categories", href: "/categories", icon: ListTree },
];

const adminNav = [
  { name: "Dashboard", href: "/", icon: LayoutDashboard },
  { name: "Resellers", href: "/resellers", icon: Users2 },
  { name: "Users", href: "/users", icon: Users },
  { name: "Packages", href: "/packages", icon: Box },
  { name: "Apps", href: "/apps", icon: Smartphone },
];

const resellerNav = [
  { name: "Dashboard", href: "/", icon: LayoutDashboard },
  { name: "Users", href: "/users", icon: Users },
  { name: "Packages", href: "/packages", icon: Box },
  { name: "Apps", href: "/apps", icon: Smartphone },
];

function ShellContent({ children }: { children: React.ReactNode }) {
  const { user, isAuthenticated, isLoading, logout } = useAuth();
  const [activeNotice, setActiveNotice] = useState<NoticeRecord | null>(null);
  const [showNoticeModal, setShowNoticeModal] = useState(false);
  const noticeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const router = useRouter();
  const pathname = usePathname();
  const logo = PlaceHolderImages.find(img => img.id === 'logo');

  // Automatically heal and assign unique 4-digit User Codes to any users missing codes
  useUserCodeAutoHealer(user);

  useEffect(() => {
    if (!isLoading && !isAuthenticated) {
      router.push("/login");
    }
  }, [isLoading, isAuthenticated, router]);

  useEffect(() => {
    if (!isAuthenticated) return;

    const q = query(
      collection(db, "notices"),
      where("isActive", "==", true)
    );

    const unsub = onSnapshot(q, (snap) => {
      if (!snap.empty) {
        const activeNotices = snap.docs.map(doc => ({
          id: doc.id,
          ...doc.data()
        } as NoticeRecord));

        activeNotices.sort((a, b) => {
          const timeA = a.createdAt?.seconds || 0;
          const timeB = b.createdAt?.seconds || 0;
          return timeB - timeA;
        });

        const notice = activeNotices[0];
        setActiveNotice(notice);

        const sessionKey = `shown_notice_${notice.id}`;
        const hasShown = sessionStorage.getItem(sessionKey);

        if (!hasShown) {
          setShowNoticeModal(true);
          sessionStorage.setItem(sessionKey, "true");

          if (noticeTimerRef.current) clearTimeout(noticeTimerRef.current);
          noticeTimerRef.current = setTimeout(() => {
            setShowNoticeModal(false);
          }, 30000);
        }
      } else {
        setActiveNotice(null);
        setShowNoticeModal(false);
        if (noticeTimerRef.current) clearTimeout(noticeTimerRef.current);
      }
    }, (err) => {
      console.error("Notice fetch error:", err);
    });

    return () => {
      unsub();
      if (noticeTimerRef.current) clearTimeout(noticeTimerRef.current);
    };
  }, [isAuthenticated]);

  if (isLoading || !isAuthenticated) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background">
        <div className="w-6 h-6 border-2 border-primary border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  const isAdminOrSub = user?.role === 'ADMIN' || user?.role === 'SUB_RESELLER';

  const navigation = user?.role === 'SUPER_ADMIN'
    ? superAdminNav
    : isAdminOrSub
      ? adminNav
      : resellerNav;

  const activePageTitle = navigation.find(n => n.href === pathname)?.name || "Dashboard";
  const roleLabel = user?.role === 'SUB_RESELLER'
    ? 'Admin'
    : (user?.role || '').replace('_', ' ').toLowerCase().replace(/\b\w/g, c => c.toUpperCase());

  return (
    <SidebarProvider>
      <div className="flex flex-col min-h-screen w-full bg-background">
        {/* Clean announcement modal */}
        <Dialog open={showNoticeModal} onOpenChange={setShowNoticeModal}>
          <DialogContent className="sm:max-w-md">
            <DialogHeader>
              <div className="flex items-center gap-2.5 mb-1">
                <div className="w-8 h-8 rounded-md bg-secondary flex items-center justify-center text-foreground">
                  <Bell className="w-4 h-4" />
                </div>
                <DialogTitle className="text-base font-semibold tracking-tight">
                  {activeNotice?.title || "Announcement"}
                </DialogTitle>
              </div>
              <DialogDescription className="text-sm text-muted-foreground leading-relaxed pt-2">
                {activeNotice?.message}
              </DialogDescription>
            </DialogHeader>
            <DialogFooter className="mt-4">
              <Button onClick={() => setShowNoticeModal(false)} className="w-full sm:w-auto">
                Acknowledge
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        <div className="flex flex-1 min-h-screen">
          <Sidebar className="saas-sidebar">
            <SidebarHeader className="h-14 px-4 border-b border-sidebar-border flex flex-row items-center">
              <Link href="/" className="flex items-center gap-2.5 min-w-0">
                <div className="w-7 h-7 rounded-md bg-secondary flex items-center justify-center overflow-hidden border border-border shrink-0">
                  {logo?.imageUrl ? (
                    <img src={logo.imageUrl} alt="Gramin TV" referrerPolicy="no-referrer" className="w-full h-full object-cover" />
                  ) : (
                    <Tv className="w-4 h-4 text-primary" />
                  )}
                </div>
                <span className="font-semibold text-[15px] tracking-tight text-foreground truncate whitespace-nowrap">
                  Gramin TV
                </span>
              </Link>
            </SidebarHeader>

            <SidebarContent className="bg-transparent py-2">
              {user?.role !== 'SUPER_ADMIN' && (
                <SidebarGroup className="px-3 pb-2">
                  <div className="px-3 py-2.5 rounded-md border border-border bg-secondary/50">
                    <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
                      <Wallet className="w-3.5 h-3.5" />
                      <span>Balance</span>
                    </div>
                    <p className="text-lg font-semibold text-foreground tabular-nums mt-0.5 font-mono">
                      ${user?.balance?.toFixed(2) || "0.00"}
                    </p>
                  </div>
                </SidebarGroup>
              )}

              <SidebarGroup className="px-2">
                <SidebarGroupLabel className="px-2 text-xs font-medium text-muted-foreground">
                  Navigation
                </SidebarGroupLabel>
                <SidebarMenu className="gap-0.5">
                  {navigation.map((item) => {
                    const isActive = pathname === item.href;
                    return (
                      <SidebarMenuItem key={item.name}>
                        <SidebarMenuButton
                          asChild
                          isActive={isActive}
                          className={cn(
                            "h-9 px-2.5 rounded-md text-sm font-medium transition-colors",
                            isActive
                              ? "bg-secondary text-foreground font-semibold"
                              : "text-muted-foreground hover:bg-secondary/60 hover:text-foreground"
                          )}
                        >
                          <Link href={item.href} className="flex items-center gap-2.5 whitespace-nowrap">
                            <item.icon className={cn("w-4 h-4 shrink-0", isActive ? "text-primary" : "text-muted-foreground")} />
                            <span>{item.name}</span>
                          </Link>
                        </SidebarMenuButton>
                      </SidebarMenuItem>
                    );
                  })}
                </SidebarMenu>
              </SidebarGroup>
            </SidebarContent>

            <SidebarFooter className="p-3 border-t border-sidebar-border space-y-2">
              <div className="flex items-center gap-2.5 px-2 py-1.5">
                <div className="w-8 h-8 rounded-md bg-secondary flex items-center justify-center shrink-0 text-muted-foreground">
                  <UserCircle className="w-5 h-5" />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium truncate text-foreground leading-tight">{user?.name}</p>
                  <p className="text-xs text-muted-foreground truncate leading-tight mt-0.5">{roleLabel}</p>
                </div>
              </div>
              <div className="flex items-center gap-1.5">
                <ThemeToggle variant="sidebar" className="flex-1" />
                <button
                  type="button"
                  onClick={logout}
                  className="h-8 px-2.5 inline-flex items-center justify-center gap-1.5 rounded-md border border-border text-xs font-medium text-muted-foreground hover:text-destructive hover:border-destructive/40 hover:bg-destructive/5 transition-colors whitespace-nowrap shrink-0"
                  title="Sign out"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  <span>Logout</span>
                </button>
              </div>
            </SidebarFooter>
          </Sidebar>

          <main className="flex-1 flex flex-col min-w-0">
            <header className="h-14 border-b border-border flex items-center justify-between px-4 md:px-6 sticky top-0 bg-card/95 backdrop-blur-sm z-30">
              <div className="flex items-center gap-3 min-w-0">
                <SidebarTrigger className="md:hidden" />
                <h1 className="text-base font-semibold tracking-tight text-foreground truncate">
                  {activePageTitle}
                </h1>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <ThemeToggle variant="header" />
              </div>
            </header>

            <div className="flex-1 p-4 md:p-6 overflow-auto flex flex-col justify-between">
              <div className="w-full max-w-[1400px] mx-auto">
                {children}
              </div>
              <div className="w-full max-w-[1400px] mx-auto mt-10">
                <TextHoverEffect
                  text="Gramin TV Admin"
                  subtext="IPTV management console"
                />
              </div>
            </div>
          </main>
        </div>
      </div>
    </SidebarProvider>
  );
}

export function Shell({ children }: { children: React.ReactNode }) {
  return <ShellContent>{children}</ShellContent>;
}
