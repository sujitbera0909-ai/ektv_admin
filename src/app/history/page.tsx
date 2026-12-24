
"use client";

import { useEffect, useState } from "react";
import { Shell } from "@/components/layout/Shell";
import { 
  History, Search, ArrowUpRight, ArrowDownLeft, 
  Loader2, X
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { 
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow 
} from "@/components/ui/table";
import { db } from "@/lib/firebase";
import { 
  collection, onSnapshot, query, orderBy, limit 
} from "firebase/firestore";
import { BalanceTransaction } from "@/types";
import { useAuth } from "@/hooks/use-auth";
import { cn } from "@/lib/utils";

export default function HistoryPage() {
  const { user: currentUser, isLoading: isAuthLoading } = useAuth();
  const [transactions, setTransactions] = useState<BalanceTransaction[]>([]);
  const [search, setSearch] = useState("");
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    if (isAuthLoading || currentUser?.role !== 'SUPER_ADMIN') return;

    const transRef = collection(db, "transactions");
    const q = query(transRef, orderBy("timestamp", "desc"), limit(500));

    const unsub = onSnapshot(q, (snap) => {
      setTransactions(snap.docs.map(doc => ({ id: doc.id, ...doc.data() } as BalanceTransaction)));
      setIsLoading(false);
    }, (err) => {
      console.error("Transactions listener error:", err);
      setIsLoading(false);
    });

    return () => unsub();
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
            <p className="text-muted-foreground text-sm">Super Admin privileges are required to view transaction history.</p>
          </div>
        </div>
      </Shell>
    );
  }

  const filtered = transactions.filter(t => 
    t.resellerName?.toLowerCase().includes(search.toLowerCase()) || 
    t.description?.toLowerCase().includes(search.toLowerCase()) ||
    t.senderName?.toLowerCase().includes(search.toLowerCase())
  );

  return (
    <Shell>
      <div className="space-y-6 animate-grow">
        <div className="flex flex-col md:flex-row gap-4 items-center justify-between">
          <div className="space-y-1">
            <h2 className="text-sm font-bold uppercase tracking-widest text-muted-foreground">Global Transaction Ledger</h2>
            <p className="text-xs text-muted-foreground">Monitor all financial activities across the platform.</p>
          </div>
          <div className="flex gap-2 w-full md:w-auto">
            <div className="relative flex-1 md:w-64">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
              <Input 
                placeholder="Search history..." 
                value={search} 
                onChange={(e) => setSearch(e.target.value)} 
                className="pl-10 h-10" 
              />
            </div>
          </div>
        </div>

        <div className="border border-border/40 rounded-xl bg-card overflow-hidden shadow-xl">
          <Table>
            <TableHeader className="bg-secondary/30">
              <TableRow>
                <TableHead className="w-[180px]">Date & Time</TableHead>
                <TableHead>Type</TableHead>
                <TableHead>Entities Involved</TableHead>
                <TableHead>Description</TableHead>
                <TableHead className="text-right">Amount</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {isLoading ? (
                <TableRow>
                  <TableCell colSpan={5} className="text-center py-20">
                    <div className="flex flex-col items-center gap-2">
                      <Loader2 className="w-8 h-8 animate-spin text-primary" />
                      <p className="text-xs text-muted-foreground uppercase font-bold tracking-widest">Fetching global ledger...</p>
                    </div>
                  </TableCell>
                </TableRow>
              ) : filtered.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={5} className="text-center py-20">
                    <div className="flex flex-col items-center gap-2 opacity-50">
                      <History className="w-10 h-10 text-muted-foreground" />
                      <p className="text-xs text-muted-foreground uppercase font-bold tracking-widest">No global transactions recorded</p>
                    </div>
                  </TableCell>
                </TableRow>
              ) : filtered.map((tx) => (
                <TableRow key={tx.id} className="hover:bg-secondary/5 transition-colors">
                  <TableCell className="text-[11px] font-medium font-mono text-muted-foreground">
                    {tx.timestamp ? new Date(tx.timestamp.seconds * 1000).toLocaleString() : "Pending..."}
                  </TableCell>
                  <TableCell>
                    <div className={cn(
                      "inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[10px] font-bold uppercase border",
                      tx.type === 'CREDIT' 
                        ? "bg-emerald-500/10 text-emerald-500 border-emerald-500/20" 
                        : "bg-rose-500/10 text-rose-500 border-rose-500/20"
                    )}>
                      {tx.type === 'CREDIT' ? <ArrowDownLeft className="w-3 h-3" /> : <ArrowUpRight className="w-3 h-3" />}
                      {tx.type}
                    </div>
                  </TableCell>
                  <TableCell>
                    <div className="flex flex-col gap-0.5">
                      <p className="text-xs font-bold">{tx.resellerName}</p>
                      {tx.senderName && (
                        <p className="text-[9px] text-muted-foreground uppercase flex items-center gap-1">
                          <span className="opacity-60">From:</span> {tx.senderName}
                        </p>
                      )}
                    </div>
                  </TableCell>
                  <TableCell>
                    <p className="text-xs text-muted-foreground max-w-md line-clamp-1">{tx.description}</p>
                  </TableCell>
                  <TableCell className={cn(
                    "text-right font-bold text-base",
                    tx.type === 'CREDIT' ? "text-emerald-500" : "text-rose-500"
                  )}>
                    {tx.type === 'CREDIT' ? '+' : '-'}${tx.amount.toFixed(2)}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      </div>
    </Shell>
  );
}
