"use client";

import React from "react";

interface TextHoverEffectProps {
  text?: string;
  subtext?: string;
  duration?: number;
}

export function TextHoverEffect({
  text = "Gramin TV",
  subtext,
}: TextHoverEffectProps) {
  return (
    <footer className="w-full border-t border-border pt-5 pb-3 flex flex-col sm:flex-row items-center justify-between gap-2 text-xs text-muted-foreground">
      <span>&copy; {new Date().getFullYear()} {text.replace(/\b\w+/g, (w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())}</span>
      {subtext ? <span>{subtext}</span> : null}
    </footer>
  );
}
