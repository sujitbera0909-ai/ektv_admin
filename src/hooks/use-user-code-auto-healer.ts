"use client";

import { useEffect, useRef } from "react";
import { db } from "@/lib/firebase";
import { 
  collection, query, where, onSnapshot, writeBatch, doc, getDocs 
} from "firebase/firestore";
import { User, AdminAccount } from "@/types";
import { generate4DigitUserCode } from "@/lib/user-code";
import { useToast } from "@/hooks/use-toast";

/**
 * Universal auto-healer hook:
 * When an Admin, Super Admin, or Reseller opens their admin panel,
 * any customer account in their scope that is missing a 4-digit User Code
 * has one generated automatically and committed atomically to Firestore.
 */
export function useUserCodeAutoHealer(currentUserAccount: AdminAccount | null) {
  const { toast } = useToast();
  const isHealingRef = useRef(false);
  const healedCountRef = useRef(0);

  useEffect(() => {
    if (!currentUserAccount) return;

    let unsubUsers = () => {};
    let unsubResellers = () => {};

    const usersRef = collection(db, "users");
    const adminsRef = collection(db, "admins");

    const performAutoHeal = async (scopedUsers: User[]) => {
      if (isHealingRef.current) return;
      
      const missingUsers = scopedUsers.filter(u => !u.userCode || u.userCode.trim() === "");
      if (missingUsers.length === 0) return;

      isHealingRef.current = true;
      try {
        // Collect all currently existing codes in memory to guarantee uniqueness
        const existingCodes = new Set<string>();
        scopedUsers.forEach(u => {
          if (u.userCode) existingCodes.add(u.userCode.toUpperCase());
        });

        let updatedCount = 0;
        // Batch in groups of 400 (Firestore limit is 500)
        for (let i = 0; i < missingUsers.length; i += 400) {
          const chunk = missingUsers.slice(i, i + 400);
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

        if (updatedCount > 0 && updatedCount !== healedCountRef.current) {
          healedCountRef.current = updatedCount;
          toast({
            title: "Auto-Assigned User Codes!",
            description: `${updatedCount} user(s) were missing codes. Unique 4-digit codes (e.g. A9H4) were automatically generated and added.`,
          });
        }
      } catch (err) {
        console.error("Auto-heal user codes error:", err);
      } finally {
        // Debounce releasing lock
        setTimeout(() => {
          isHealingRef.current = false;
        }, 1500);
      }
    };

    if (currentUserAccount.role === 'SUPER_ADMIN') {
      // Super admin can see all users
      unsubUsers = onSnapshot(query(usersRef), (snap) => {
        const allUsers = snap.docs.map(d => ({ id: d.id, ...d.data() } as User));
        performAutoHeal(allUsers);
      }, (err) => {
        console.error("Super Admin auto-healer user snapshot error:", err);
      });
    } else if (currentUserAccount.role === 'ADMIN' || currentUserAccount.role === 'SUB_RESELLER') {
      // Admin: query their resellers first, then listen to users
      const qResellers = query(adminsRef, where("parentId", "==", currentUserAccount.id));
      unsubResellers = onSnapshot(qResellers, (rSnap) => {
        const myResellers = rSnap.docs.map(doc => ({ id: doc.id, ...doc.data() } as AdminAccount));
        const resellerIds = new Set(myResellers.map(r => r.id));
        const resellerCodes = new Set(myResellers.map(r => r.partnerCode?.toUpperCase()).filter(Boolean));
        const myAdminId = currentUserAccount.id;
        const myAdminCode = currentUserAccount.partnerCode?.toUpperCase();

        if (unsubUsers) unsubUsers();
        unsubUsers = onSnapshot(usersRef, (uSnap) => {
          const allUsers = uSnap.docs.map(doc => ({ id: doc.id, ...doc.data() } as User));
          const filtered = allUsers.filter(u => {
            if (u.adminId && u.adminId === myAdminId) return true;
            if (u.adminPartnerCode && myAdminCode && u.adminPartnerCode.toUpperCase() === myAdminCode) return true;
            if (u.resellerId && resellerIds.has(u.resellerId)) return true;
            if (u.partnerCode && resellerCodes.has(u.partnerCode.toUpperCase())) return true;
            if (u.resellerId === myAdminId) return true;
            if (u.partnerCode && myAdminCode && u.partnerCode.toUpperCase() === myAdminCode) return true;
            return false;
          });
          performAutoHeal(filtered);
        });
      });
    } else {
      // RESELLER: View and auto-heal only their own users (match resellerId or partnerCode case-insensitively)
      const myResellerId = currentUserAccount.id;
      const myPartnerCode = currentUserAccount.partnerCode?.toUpperCase();
      unsubUsers = onSnapshot(usersRef, (snap) => {
        const allUsers = snap.docs.map(doc => ({ id: doc.id, ...doc.data() } as User));
        const myUsers = allUsers.filter(u =>
          u.resellerId === myResellerId ||
          (myPartnerCode && u.partnerCode?.toUpperCase() === myPartnerCode)
        );
        performAutoHeal(myUsers);
      });
    }

    return () => {
      unsubUsers();
      unsubResellers();
    };
  }, [currentUserAccount, toast]);
}
