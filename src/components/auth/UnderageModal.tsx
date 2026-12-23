"use client";

import { useEffect, useId, useRef } from "react";
import { createPortal } from "react-dom";
import { motion } from "framer-motion";
import { ShieldX } from "lucide-react";
import { MINIMUM_AGE } from "@/lib/age";

/**
 * The hard stop for an under-age birthdate.
 *
 * Deliberately not dismissible by clicking the backdrop — a stray click
 * shouldn't wave away a gate. Escape and the button both close it, because a
 * dialog you can't escape from a keyboard is broken, and the gate isn't
 * enforced by this component anyway: the submit stays disabled and the server
 * action re-checks the date regardless of what happens here.
 *
 * Closing clears the picker. Mis-selecting a year in a 100-entry dropdown is
 * common enough that leaving the wrong date on screen behind a blocking modal
 * would read as a dead end.
 */
export function UnderageModal({ age, onClose }: { age: number; onClose: () => void }) {
  const dialogRef = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const descId = useId();

  useEffect(() => {
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previous;
    };
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  useEffect(() => {
    dialogRef.current?.focus();
  }, []);

  const years = age === 1 ? "year" : "years";

  return createPortal(
    <div className="fixed inset-0 z-100 flex items-center justify-center p-4">
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        transition={{ duration: 0.2 }}
        className="absolute inset-0 bg-abyss/88 backdrop-blur-md"
        aria-hidden="true"
      />

      <motion.div
        ref={dialogRef}
        role="alertdialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={descId}
        tabIndex={-1}
        initial={{ opacity: 0, scale: 0.9, y: 18 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        transition={{ type: "spring", stiffness: 420, damping: 26 }}
        className="glass-strong relative w-full max-w-md overflow-hidden rounded-3xl p-7 text-center sm:p-9"
        style={{
          borderColor: "color-mix(in oklab, var(--color-danger) 38%, transparent)",
          boxShadow:
            "0 0 60px -20px color-mix(in oklab, var(--color-danger) 60%, transparent), 0 24px 60px -24px rgba(0,0,0,0.9)",
        }}
      >
        {/* Danger wash — sits behind the content, never over it. */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 -top-24 h-48 opacity-70 blur-3xl"
          style={{
            background:
              "radial-gradient(ellipse at center, color-mix(in oklab, var(--color-danger) 55%, transparent), transparent 70%)",
          }}
        />

        <div className="relative">
          <motion.span
            initial={{ scale: 0.5, rotate: -12 }}
            animate={{ scale: 1, rotate: 0 }}
            transition={{ type: "spring", stiffness: 380, damping: 18, delay: 0.08 }}
            className="mx-auto mb-5 grid h-16 w-16 place-items-center rounded-2xl bg-danger/15 text-danger ring-1 ring-danger/40"
          >
            <ShieldX className="h-8 w-8" />
          </motion.span>

          <h2
            id={titleId}
            className="font-display text-2xl font-extrabold leading-tight text-ink sm:text-[1.75rem]"
          >
            Come back when you&apos;re {MINIMUM_AGE}
          </h2>

          <p id={descId} className="mt-3 text-sm leading-relaxed text-ink-muted">
            You&apos;re <strong className="font-bold text-danger">{age} {years} old</strong>, and
            EXPoints is {MINIMUM_AGE}+ only. Our Terms of Service require every account holder to
            be at least {MINIMUM_AGE}, so we can&apos;t sign you up yet.
          </p>

          <p className="mt-4 rounded-xl border border-white/10 bg-white/4 px-3.5 py-3 text-[0.8rem] leading-relaxed text-ink-faint">
            Picked the wrong date? Close this and try again — nothing has been saved, and your
            birthdate never leaves this page.
          </p>

          <button
            type="button"
            onClick={onClose}
            autoFocus
            className="btn-primary mt-6 flex h-12 w-full items-center justify-center rounded-xl text-[0.95rem] tracking-wide"
          >
            I UNDERSTAND
          </button>
        </div>
      </motion.div>
    </div>,
    document.body,
  );
}
