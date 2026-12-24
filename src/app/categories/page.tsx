
"use client";

import { useEffect, useState } from "react";
import { Shell } from "@/components/layout/Shell";
import { Plus, Trash2, Edit2, ListTree, Loader2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { db } from "@/lib/firebase";
import { collection, onSnapshot, addDoc, deleteDoc, doc, updateDoc } from "firebase/firestore";
import { Category } from "@/types";
import { useToast } from "@/hooks/use-toast";
import { useAuth } from "@/hooks/use-auth";
import { errorEmitter } from "@/firebase/error-emitter";
import { FirestorePermissionError } from "@/firebase/errors";

export default function CategoriesPage() {
  const { user: currentUser, isLoading: isAuthLoading } = useAuth();
  const [categories, setCategories] = useState<Category[]>([]);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingCategory, setEditingCategory] = useState<Category | null>(null);
  const [name, setName] = useState("");
  const { toast } = useToast();

  useEffect(() => {
    if (isAuthLoading || currentUser?.role !== 'SUPER_ADMIN') return;

    const unsub = onSnapshot(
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
    return unsub;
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
            <p className="text-muted-foreground text-sm">Super Admin privileges are required to manage categories.</p>
          </div>
        </div>
      </Shell>
    );
  }

  const handleSave = () => {
    const data = { name };
    if (editingCategory) {
      updateDoc(doc(db, "categories", editingCategory.id), data)
        .catch(err => {
          errorEmitter.emit('permission-error', new FirestorePermissionError({
            path: `categories/${editingCategory.id}`,
            operation: 'update',
            requestResourceData: data
          }));
        });
    } else {
      addDoc(collection(db, "categories"), data)
        .catch(err => {
          errorEmitter.emit('permission-error', new FirestorePermissionError({
            path: 'categories',
            operation: 'create',
            requestResourceData: data
          }));
        });
    }
    setIsModalOpen(false);
    setName("");
    setEditingCategory(null);
    toast({ title: "Operation initiated" });
  };

  const handleDelete = (id: string) => {
    deleteDoc(doc(db, "categories", id))
      .catch(err => {
        errorEmitter.emit('permission-error', new FirestorePermissionError({
          path: `categories/${id}`,
          operation: 'delete'
        }));
      });
  };

  return (
    <Shell>
      <div className="space-y-6 animate-grow">
        <div className="flex justify-between items-center">
          <h2 className="text-sm font-bold uppercase tracking-widest text-muted-foreground">Content Segments</h2>
          <Button onClick={() => { setEditingCategory(null); setName(""); setIsModalOpen(true); }} className="gap-2">
            <Plus className="w-4 h-4" /> Add Category
          </Button>
        </div>

        <div className="border rounded-xl bg-card overflow-hidden">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Category Name</TableHead>
                <TableHead className="text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {categories.map(cat => (
                <TableRow key={cat.id}>
                  <TableCell className="font-medium flex items-center gap-2">
                    <ListTree className="w-4 h-4 text-primary" />
                    {cat.name}
                  </TableCell>
                  <TableCell className="text-right space-x-2">
                    <Button variant="ghost" size="icon" onClick={() => { setEditingCategory(cat); setName(cat.name); setIsModalOpen(true); }}><Edit2 className="w-4 h-4" /></Button>
                    <Button variant="ghost" size="icon" className="hover:text-destructive" onClick={() => handleDelete(cat.id)}><Trash2 className="w-4 h-4" /></Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>

        <Dialog open={isModalOpen} onOpenChange={setIsModalOpen}>
          <DialogContent className="sm:max-w-md">
            <DialogHeader><DialogTitle>{editingCategory ? "Edit Category" : "Add Category"}</DialogTitle></DialogHeader>
            <div className="py-4">
              <label className="text-sm font-medium mb-2 block">Category Name</label>
              <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Movies, Sports, News" />
            </div>
            <DialogFooter><Button onClick={handleSave} className="w-full">Save Category</Button></DialogFooter>
          </DialogContent>
        </Dialog>
      </div>
    </Shell>
  );
}
