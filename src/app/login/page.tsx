"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/hooks/use-auth";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardHeader, CardTitle, CardContent, CardDescription } from "@/components/ui/card";
import { Loader2, Tv } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { PlaceHolderImages } from "@/lib/placeholder-images";
import { ThemeToggle } from "@/components/theme/ThemeToggle";

export default function LoginPage() {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [isLoggingIn, setIsLoggingIn] = useState(false);
  const { login } = useAuth();
  const router = useRouter();
  const { toast } = useToast();
  const logo = PlaceHolderImages.find(img => img.id === 'logo');

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsLoggingIn(true);
    try {
      await login(username, password);
      router.push("/");
    } catch (err: any) {
      toast({
        title: "Sign in failed",
        description: err.message || "Invalid username or password.",
        variant: "destructive",
      });
      setIsLoggingIn(false);
    }
  };

  return (
    <div className="min-h-screen flex flex-col justify-between bg-background p-6">
      <div className="flex items-center justify-between max-w-6xl w-full mx-auto">
        <div className="flex items-center gap-2.5">
          <div className="w-7 h-7 rounded-md bg-card border border-border flex items-center justify-center overflow-hidden">
            {logo ? (
              <img src={logo.imageUrl} alt="Gramin TV" referrerPolicy="no-referrer" className="w-full h-full object-cover" />
            ) : (
              <Tv className="text-primary w-4 h-4" />
            )}
          </div>
          <span className="text-sm font-semibold tracking-tight text-foreground">Gramin TV</span>
        </div>
        <ThemeToggle />
      </div>

      <div className="flex-1 flex items-center justify-center py-10">
        <Card className="w-full max-w-sm border border-border shadow-sm bg-card rounded-lg">
          <CardHeader className="space-y-1.5 pb-4">
            <CardTitle className="text-xl font-semibold tracking-tight text-foreground">
              Sign in to Gramin TV
            </CardTitle>
            <CardDescription className="text-sm text-muted-foreground">
              Enter your admin or reseller credentials to continue.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleLogin} className="space-y-4">
              <div className="space-y-1.5">
                <label htmlFor="login-username" className="text-sm font-medium text-foreground">
                  Username
                </label>
                <Input
                  id="login-username"
                  placeholder="Enter username"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  className="h-10"
                  required
                />
              </div>
              <div className="space-y-1.5">
                <label htmlFor="login-password" className="text-sm font-medium text-foreground">
                  Password
                </label>
                <Input
                  id="login-password"
                  type="password"
                  placeholder="Enter password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="h-10"
                  required
                />
              </div>
              <Button type="submit" className="w-full h-10 font-medium" disabled={isLoggingIn}>
                {isLoggingIn && <Loader2 className="w-4 h-4 animate-spin mr-2" />}
                {isLoggingIn ? "Signing in..." : "Sign in"}
              </Button>
              <p className="text-xs text-center text-muted-foreground pt-1">
                Accounts lock for 24 hours after 3 failed attempts.
              </p>
            </form>
          </CardContent>
        </Card>
      </div>

      <p className="text-xs text-center text-muted-foreground">
        &copy; {new Date().getFullYear()} Gramin TV Admin
      </p>
    </div>
  );
}
