
"use client";

import { useState, useEffect, createContext, useContext, useCallback, useRef } from "react";
import { useRouter } from "next/navigation";
import { signInAnonymously, onAuthStateChanged, signOut } from "firebase/auth";
import { collection, query, where, getDocs, doc, onSnapshot, updateDoc, getDoc, setDoc } from "firebase/firestore";
import { auth, db } from "@/lib/firebase";
import { AdminAccount, AdminRole, User } from "@/types";

interface AuthContextType {
  user: AdminAccount | null;
  isAuthenticated: boolean;
  isLoading: boolean;
  login: (username: string, pass: string, options?: { restrictToRole?: AdminRole | AdminRole[] }) => Promise<boolean>;
  logout: () => void;
  checkGlobalExpiries: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | null>(null);

const SEED_USERNAME = "Sujit@123";
const SEED_PASSWORD = "Sujit@123";

const LOCKOUT_KEY = "streamflow_lockout_time";
const ATTEMPTS_KEY = "streamflow_login_attempts";
const MAX_ATTEMPTS = 3;
const LOCKOUT_DURATION = 24 * 60 * 60 * 1000; // 24 hours in ms

export const AuthProvider = ({ children }: { children: React.ReactNode }) => {
  const [user, setUser] = useState<AdminAccount | null>(null);
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const router = useRouter();
  const unsubDocRef = useRef<(() => void) | null>(null);

  const handleLogout = useCallback(async () => {
    if (unsubDocRef.current) {
      unsubDocRef.current();
      unsubDocRef.current = null;
    }
    await signOut(auth);
    localStorage.removeItem("streamflow_admin_id");
    
    // Clear all shown notice flags on logout so they re-trigger on next login
    Object.keys(sessionStorage).forEach(key => {
      if (key.startsWith('shown_notice_')) sessionStorage.removeItem(key);
    });

    setUser(null);
    setIsAuthenticated(false);
    setIsLoading(false);
    router.push("/login");
  }, [router]);

  useEffect(() => {
    const unsubAuth = onAuthStateChanged(auth, async (firebaseUser) => {
      const storedUserId = typeof window !== 'undefined' ? localStorage.getItem("streamflow_admin_id") : null;
      
      if (!firebaseUser) {
        if (storedUserId) {
          try {
            await signInAnonymously(auth);
          } catch (e) {
            console.error("Failed auto-auth:", e);
            setIsLoading(false);
          }
        } else {
          setIsLoading(false);
        }
        return;
      }

      // We have a firebase user
      if (!storedUserId) {
        setIsLoading(false);
        return;
      }

      if (storedUserId === "seed_admin") {
        const adminData: AdminAccount = {
          id: "seed_admin",
          username: SEED_USERNAME,
          name: "Super Admin",
          role: "SUPER_ADMIN",
          partnerCode: "ROOT",
          balance: 0,
          createdAt: new Date().toISOString()
        };
        setUser(adminData);
        setIsAuthenticated(true);
        setIsLoading(false);
        autoAssignMissingUserCodes();
        
        // Ensure seed admin exists in DB with ROOT partnerCode
        const adminRef = doc(db, "admins", "seed_admin");
        getDoc(adminRef).then(snap => {
          if (!snap.exists()) {
            setDoc(adminRef, { ...adminData, password: SEED_PASSWORD });
          } else if (snap.data()?.partnerCode !== "ROOT") {
            updateDoc(adminRef, { partnerCode: "ROOT" });
          }
        });
      } else {
        if (unsubDocRef.current) unsubDocRef.current();
        unsubDocRef.current = onSnapshot(
          doc(db, "admins", storedUserId), 
          (docSnap) => {
            if (docSnap.exists()) {
              const data = docSnap.data() as AdminAccount;
              setUser({ ...data, id: docSnap.id });
              setIsAuthenticated(true);
              autoAssignMissingUserCodes();
            } else {
              handleLogout();
            }
            setIsLoading(false);
          },
          (error) => {
            console.error("Admin listener error:", error);
            setIsLoading(false);
          }
        );
      }
    });

    return () => {
      unsubAuth();
      if (unsubDocRef.current) unsubDocRef.current();
    };
  }, [handleLogout]);

  // Inactivity Auto-Logout Logic (8 Minutes)
  useEffect(() => {
    if (!isAuthenticated) return;

    let inactivityTimer: ReturnType<typeof setTimeout>;

    const resetTimer = () => {
      if (inactivityTimer) clearTimeout(inactivityTimer);
      inactivityTimer = setTimeout(() => {
        handleLogout();
      }, 8 * 60 * 1000);
    };

    const activityEvents = ['mousedown', 'mousemove', 'keypress', 'scroll', 'touchstart', 'click'];
    activityEvents.forEach(event => window.addEventListener(event, resetTimer));
    resetTimer();

    return () => {
      if (inactivityTimer) clearTimeout(inactivityTimer);
      activityEvents.forEach(event => window.removeEventListener(event, resetTimer));
    };
  }, [isAuthenticated, handleLogout]);

  const autoAssignMissingUserCodes = async () => {
    try {
      const usersRef = collection(db, "users");
      const snap = await getDocs(usersRef);
      if (snap.empty) return;

      const allUsers = snap.docs.map(d => ({ id: d.id, ...d.data() } as User));
      const missingUsers = allUsers.filter(u => !u.userCode || u.userCode.trim() === "");

      if (missingUsers.length === 0) return;

      const existingCodes = new Set<string>();
      allUsers.forEach(u => {
        if (u.userCode) existingCodes.add(u.userCode.toUpperCase().trim());
      });

      const { writeBatch, doc: firestoreDoc } = await import("firebase/firestore");
      const { generate4DigitUserCode } = await import("@/lib/user-code");

      for (let i = 0; i < missingUsers.length; i += 450) {
        const chunk = missingUsers.slice(i, i + 450);
        const batch = writeBatch(db);
        for (const u of chunk) {
          const newCode = generate4DigitUserCode(existingCodes);
          existingCodes.add(newCode);

          const uRef = firestoreDoc(db, "users", u.id);
          batch.update(uRef, {
            userCode: newCode,
            verifyCode: u.verifyCode !== undefined ? u.verifyCode : ""
          });
        }
        await batch.commit();
      }
      console.log(`Auto-assigned 4-digit User Codes for ${missingUsers.length} user accounts.`);
    } catch (err) {
      console.error("Auto assign user code error:", err);
    }
  };

  const checkGlobalExpiries = async () => {
    try {
      const today = new Date().toISOString().split('T')[0];
      const q = query(collection(db, "users"), where("status", "==", "ACTIVE"));
      const snap = await getDocs(q);
      
      snap.docs.forEach(uDoc => {
        const data = uDoc.data() as User;
        if (data.expiryDate && data.expiryDate < today) {
          updateDoc(doc(db, "users", uDoc.id), { status: 'EXPIRED' });
        }
      });
    } catch (err) {
      console.error("Global expiry check failed:", err);
    }
  };

  const login = async (
    username: string, 
    pass: string, 
    options?: { restrictToRole?: AdminRole | AdminRole[] }
  ) => {
    // Check lockout first
    const lockoutTime = typeof window !== 'undefined' ? localStorage.getItem(LOCKOUT_KEY) : null;
    if (lockoutTime) {
      const remaining = parseInt(lockoutTime) - Date.now();
      if (remaining > 0) {
        const hours = Math.ceil(remaining / (1000 * 60 * 60));
        throw new Error(`Account locked for security. Too many failed attempts. Try again in ${hours} hours.`);
      } else {
        localStorage.removeItem(LOCKOUT_KEY);
        localStorage.removeItem(ATTEMPTS_KEY);
      }
    }

    try {
      // Robust anonymous sign-in check
      if (!auth.currentUser) {
        await signInAnonymously(auth);
      }

      let authUser: AdminAccount | null = null;
      let loginSuccess = false;

      const cleanUsername = username.trim();
      const cleanPass = pass.trim();

      // Check Seed Admin
      if (cleanUsername === SEED_USERNAME && cleanPass === SEED_PASSWORD) {
        authUser = {
          id: "seed_admin",
          username: SEED_USERNAME,
          name: "Super Admin",
          role: "SUPER_ADMIN",
          partnerCode: "ROOT",
          balance: 0,
          createdAt: new Date().toISOString()
        };
        loginSuccess = true;
        localStorage.setItem("streamflow_admin_id", "seed_admin");
        const adminRef = doc(db, "admins", "seed_admin");
        getDoc(adminRef).then(snap => {
          if (!snap.exists()) {
            setDoc(adminRef, { ...authUser, password: SEED_PASSWORD });
          } else if (snap.data()?.partnerCode !== "ROOT") {
            updateDoc(adminRef, { partnerCode: "ROOT" });
          }
        }).catch(() => {});
      } else {
        // Check DB Admins
        const q = query(collection(db, "admins"), where("username", "==", cleanUsername));
        const querySnapshot = await getDocs(q);

        if (!querySnapshot.empty) {
          const adminDoc = querySnapshot.docs[0];
          const adminData = adminDoc.data() as AdminAccount;

          if ((adminData.password || "").trim() === cleanPass) {
            // Check role restriction if provided
            if (options?.restrictToRole) {
              const allowedRoles = Array.isArray(options.restrictToRole) ? options.restrictToRole : [options.restrictToRole];
              if (!allowedRoles.includes(adminData.role)) {
                throw new Error("Account role not authorized for this portal.");
              }
            }

            authUser = { ...adminData, id: adminDoc.id };
            loginSuccess = true;
            localStorage.setItem("streamflow_admin_id", adminDoc.id);
          }
        }
      }

      if (loginSuccess && authUser) {
        localStorage.removeItem(ATTEMPTS_KEY);
        localStorage.removeItem(LOCKOUT_KEY);
        setUser(authUser);
        setIsAuthenticated(true);
        setIsLoading(false);
        checkGlobalExpiries();
        autoAssignMissingUserCodes();
        return true;
      } else {
        const currentAttempts = parseInt(localStorage.getItem(ATTEMPTS_KEY) || "0") + 1;
        if (currentAttempts >= MAX_ATTEMPTS) {
          localStorage.setItem(LOCKOUT_KEY, (Date.now() + LOCKOUT_DURATION).toString());
          throw new Error("Too many failed attempts. Your access is blocked for 24 hours.");
        } else {
          localStorage.setItem(ATTEMPTS_KEY, currentAttempts.toString());
          throw new Error(`Invalid credentials. You have ${MAX_ATTEMPTS - currentAttempts} attempts remaining before 24h lockout.`);
        }
      }
    } catch (err: any) {
      console.error("Login process error:", err);
      throw err;
    }
  };

  return (
    <AuthContext.Provider value={{ user, isAuthenticated, isLoading, login, logout: handleLogout, checkGlobalExpiries }}>
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) throw new Error("useAuth must be used within AuthProvider");
  return context;
};
