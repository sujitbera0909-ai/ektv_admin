
"use client";

import { useEffect, useState } from "react";
import { Shell } from "@/components/layout/Shell";
import { 
  Plus, Bell, Trash2, Edit2, Loader2, X, Megaphone, 
  CheckCircle2, AlertTriangle
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { 
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow 
} from "@/components/ui/table";
import { 
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogDescription 
} from "@/components/ui/dialog";
import { 
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, 
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle 
} from "@/components/ui/alert-dialog";
import { Switch } from "@/components/ui/switch";
import { db } from "@/lib/firebase";
import { 
  collection, onSnapshot, addDoc, deleteDoc, doc, updateDoc, 
  serverTimestamp, query 
} from "firebase/firestore";
import { NoticeRecord } from "@/types";
import { useToast } from "@/hooks/use-toast";
import { useAuth } from "@/hooks/use-auth";
import { cn } from "@/lib/utils";
import { errorEmitter } from "@/firebase/error-emitter";
import { FirestorePermissionError } from "@/firebase/errors";

export default function NoticesPage() {
  const { user: currentUser, isLoading: isAuthLoading } = useAuth();
  const [notices, setNotices] = useState<NoticeRecord[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingNotice, setEditingNotice] = useState<NoticeRecord | null>(null);
  const [noticeToDelete, setNoticeToDelete] = useState<string | null>(null);

  const [formTitle, setFormTitle] = useState("");
  const [formMessage, setFormMessage] = useState("");
  const [formIsActive, setFormIsActive] = useState(true);

  const { toast } = useToast();

  useEffect(() => {
    if (isAuthLoading) return;
    if (currentUser?.role !== 'SUPER_ADMIN') return;

    // Use a simple query to avoid composite index errors
    const q = query(collection(db, "notices"));
    const unsub = onSnapshot(q, (snap) => {
      const data = snap.docs.map(doc => ({ id: doc.id, ...doc.data() } as NoticeRecord));
      // Sort client-side by createdAt descending
      data.sort((a, b) => (b.createdAt?.seconds || 0) - (a.createdAt?.seconds || 0));
      setNotices(data);
      setIsLoading(false);
    });

    return unsub;
  }, [currentUser, isAuthLoading]);

  if (isAuthLoading || (currentUser?.role === 'SUPER_ADMIN' && isLoading)) {
    return <Shell><div className="flex items-center justify-center h-[60vh]"><Loader2 className="animate-spin text-primary" /></div></Shell>;
  }

  if (currentUser?.role !== 'SUPER_ADMIN') {
    return (
      <Shell>
        <div className="flex flex-col items-center justify-center h-[60vh] space-y-4">
          <div className="p-4 bg-destructive/10 rounded-full"><X className="w-12 h-12 text-destructive" /></div>
          <div className="text-center">
            <h2 className="text-xl font-bold uppercase tracking-widest text-destructive">Access Denied</h2>
            <p className="text-muted-foreground text-sm">Notice management is restricted to Super Admin.</p>
          </div>
        </div>
      </Shell>
    );
  }

  const handleSave = () => {
    if (!formTitle || !formMessage) return;

    const data = {
      title: formTitle,
      message: formMessage,
      isActive: formIsActive,
      createdAt: serverTimestamp()
    };

    if (editingNotice) {
      updateDoc(doc(db, "notices", editingNotice.id), data)
        .then(() => toast({ title: "Notice Updated" }))
        .catch(async (serverError) => {
          errorEmitter.emit('permission-error', new FirestorePermissionError({
            path: `notices/${editingNotice.id}`,
            operation: 'update',
            requestResourceData: data,
          }));
        });
    } else {
      addDoc(collection(db, "notices"), data)
        .then(() => toast({ title: "Announcement Published" }))
        .catch(async (serverError) => {
          errorEmitter.emit('permission-error', new FirestorePermissionError({
            path: 'notices',
            operation: 'create',
            requestResourceData: data,
          }));
        });
    }
    setIsModalOpen(false);
    resetForm();
  };

  const resetForm = () => {
    setFormTitle(""); setFormMessage(""); setFormIsActive(true); setEditingNotice(null);
  };

  const openEdit = (notice: NoticeRecord) => {
    setEditingNotice(notice);
    setFormTitle(notice.title);
    setFormMessage(notice.message);
    setFormIsActive(notice.isActive);
    setIsModalOpen(true);
  };

  const toggleStatus = (notice: NoticeRecord) => {
    const data = { isActive: !notice.isActive };
    const docRef = doc(db, "notices", notice.id);
    updateDoc(docRef, data)
      .then(() => toast({ title: notice.isActive ? "Notice Disabled" : "Notice Enabled" }))
      .catch(async (serverError) => {
        errorEmitter.emit('permission-error', new FirestorePermissionError({
          path: docRef.path,
          operation: 'update',
          requestResourceData: data,
        }));
      });
  };

  const confirmDelete = () => {
    if (!noticeToDelete) return;
    const docRef = doc(db, "notices", noticeToDelete);
    deleteDoc(docRef)
      .then(() => {
        toast({ title: "Notice Permanently Removed" });
        setNoticeToDelete(null);
      })
      .catch(async (serverError) => {
        errorEmitter.emit('permission-error', new FirestorePermissionError({
          path: docRef.path,
          operation: 'delete',
        }));
        setNoticeToDelete(null);
      });
  };

  return (
    <Shell>
      <div className="space-y-6 animate-grow">
        <div className="flex flex-col md:flex-row gap-4 items-center justify-between">
          <div className="space-y-1">
            <h2 className="text-sm font-bold uppercase tracking-widest text-muted-foreground">Broadcast Center</h2>
            <p className="text-xs text-muted-foreground">Send global alerts to all staff dashboards.</p>
          </div>
          <Button onClick={() => { resetForm(); setIsModalOpen(true); }} className="gap-2 shadow-lg shadow-primary/20">
            <Plus className="w-4 h-4" /> Create Broadcast
          </Button>
        </div>

        <div className="border border-border/40 rounded-xl bg-card overflow-hidden shadow-xl">
          <Table>
            <TableHeader className="bg-secondary/30">
              <TableRow>
                <TableHead className="w-12 text-center"><Bell className="w-4 h-4 mx-auto" /></TableHead>
                <TableHead>Announcement Details</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Date Published</TableHead>
                <TableHead className="text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {notices.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={5} className="text-center py-12 text-muted-foreground font-bold opacity-50 uppercase text-[10px] tracking-widest">
                    No active broadcasts
                  </TableCell>
                </TableRow>
              ) : notices.map((notice) => (
                <TableRow key={notice.id} className="hover:bg-secondary/5 transition-colors">
                  <TableCell className="text-center">
                    {notice.isActive ? <CheckCircle2 className="w-4 h-4 text-emerald-500 mx-auto" /> : <AlertTriangle className="w-4 h-4 text-muted-foreground/30 mx-auto" />}
                  </TableCell>
                  <TableCell>
                    <div className="font-bold max-w-xs truncate">{notice.title}</div>
                    <div className="text-[10px] text-muted-foreground line-clamp-1">{notice.message}</div>
                  </TableCell>
                  <TableCell>
                    <div className="flex items-center gap-2">
                       <Switch checked={notice.isActive} onCheckedChange={() => toggleStatus(notice)} />
                       <span className={cn(
                         "text-[10px] font-bold uppercase",
                         notice.isActive ? "text-emerald-500" : "text-muted-foreground"
                       )}>{notice.isActive ? 'Active' : 'Disabled'}</span>
                    </div>
                  </TableCell>
                  <TableCell>
                    <div className="text-[11px] font-mono text-muted-foreground">
                      {notice.createdAt ? new Date(notice.createdAt.seconds * 1000).toLocaleString() : "Pending"}
                    </div>
                  </TableCell>
                  <TableCell className="text-right space-x-1">
                    <Button variant="ghost" size="icon" onClick={() => openEdit(notice)}><Edit2 className="w-4 h-4" /></Button>
                    <Button variant="ghost" size="icon" className="hover:text-destructive" onClick={() => setNoticeToDelete(notice.id)}><Trash2 className="w-4 h-4" /></Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>

        <Dialog open={isModalOpen} onOpenChange={setIsModalOpen}>
          <DialogContent className="sm:max-w-lg">
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2">
                <Megaphone className="w-5 h-5 text-primary" />
                {editingNotice ? "Edit Broadcast" : "New Global Broadcast"}
              </DialogTitle>
              <DialogDescription>This message will appear at the top of all user panels.</DialogDescription>
            </DialogHeader>
            <div className="space-y-4 py-4">
              <div className="space-y-2">
                <label className="text-xs font-bold uppercase text-muted-foreground">Notice Title</label>
                <Input value={formTitle} onChange={(e) => setFormTitle(e.target.value)} placeholder="e.g. Server Maintenance" />
              </div>
              <div className="space-y-2">
                <label className="text-xs font-bold uppercase text-muted-foreground">Broadcast Message</label>
                <Textarea 
                  value={formMessage} 
                  onChange={(e) => setFormMessage(e.target.value)} 
                  placeholder="Enter your detailed message here..."
                  className="min-h-[120px] resize-none"
                />
              </div>
              <div className="flex items-center justify-between p-4 bg-secondary/20 rounded-xl border border-border/40">
                <div className="space-y-0.5">
                  <p className="text-sm font-bold uppercase tracking-tight">Active Visibility</p>
                  <p className="text-[10px] text-muted-foreground">Show this notice immediately after publishing.</p>
                </div>
                <Switch checked={formIsActive} onCheckedChange={setFormIsActive} />
              </div>
            </div>
            <DialogFooter>
              <Button onClick={handleSave} className="w-full h-12 shadow-lg shadow-primary/20">
                Publish Announcement
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        <AlertDialog open={!!noticeToDelete} onOpenChange={(open) => !open && setNoticeToDelete(null)}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Delete Announcement?</AlertDialogTitle>
              <AlertDialogDescription>
                This will permanently remove the broadcast from all staff dashboards. This action cannot be undone.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Cancel</AlertDialogCancel>
              <AlertDialogAction onClick={confirmDelete} className="bg-destructive hover:bg-destructive/90">
                Permanently Remove
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </div>
    </Shell>
  );
}
