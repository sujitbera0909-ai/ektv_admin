"use client";

import React from "react";
import { useTheme } from "@/hooks/use-theme";
import { Sun, Moon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

interface ThemeToggleProps {
  variant?: "header" | "sidebar" | "compact";
  className?: string;
}

export function ThemeToggle({ variant = "header", className }: ThemeToggleProps) {
  const { toggleTheme, isDark } = useTheme();

  if (variant === "sidebar") {
    return (
      <button
        type="button"
        onClick={toggleTheme}
        className={cn(
          "h-8 px-2.5 inline-flex items-center justify-center gap-1.5 rounded-md border border-border bg-background hover:bg-secondary text-xs font-medium text-muted-foreground hover:text-foreground transition-colors whitespace-nowrap shrink-0",
          className
        )}
        title={isDark ? "Switch to light mode" : "Switch to dark mode"}
        aria-label="Toggle theme"
      >
        {isDark ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
        <span>{isDark ? "Light" : "Dark"}</span>
      </button>
    );
  }

  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      onClick={toggleTheme}
      className={cn(
        "h-8 px-2.5 gap-1.5 rounded-md text-xs font-medium whitespace-nowrap shrink-0",
        className
      )}
      title={isDark ? "Switch to light mode" : "Switch to dark mode"}
      aria-label="Toggle theme"
    >
      {isDark ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
      <span className="hidden sm:inline">{isDark ? "Light" : "Dark"}</span>
    </Button>
  );
}
