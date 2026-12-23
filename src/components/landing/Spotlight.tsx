"use client";

import { useRef } from "react";
import { cn } from "@/lib/utils";

/**
 * Pointer-following glow for a grid of cards.
 *
 * One listener on the container writes the pointer position into CSS variables
 * on the card underneath it; the glow itself is pure CSS (.spotlight-card in
 * globals.css). Only the hovered card repaints, and nothing runs at all on
 * touch screens or when the pointer is elsewhere.
 */
export function Spotlight({ className, children }: { className?: string; children: React.ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);

  const onMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType !== "mouse") return;
    const card = (e.target as HTMLElement).closest<HTMLElement>(".spotlight-card");
    if (!card || !ref.current?.contains(card)) return;
    const r = card.getBoundingClientRect();
    card.style.setProperty("--mx", `${e.clientX - r.left}px`);
    card.style.setProperty("--my", `${e.clientY - r.top}px`);
  };

  return (
    <div ref={ref} onPointerMove={onMove} className={cn(className)}>
      {children}
    </div>
  );
}
