"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { motion } from "framer-motion";
import { Check, ScrollText, X } from "lucide-react";
import { TERMS_SUMMARY } from "./terms-copy";
import { cn } from "@/lib/utils";

/**
 * The signup consent gate: a checkbox that gates the submit button, and the
 * modal it opens.
 *
 * WHY THE CHECKBOX IS CONTROLLED BY THE PARENT
 * The register form is already controlled on purpose (see AuthForm's Field
 * comment — an uncontrolled `<form action={fn}>` gets reset by React after the
 * action returns). Acceptance has to survive a failed submit the same way the
 * typed values do, or a username collision would silently un-tick the box and
 * the next submit would fail on a different error.
 *
 * ACCEPTING FROM INSIDE THE MODAL
 * The primary button in the dialog ticks the box and closes. That is the path
 * most people take, and it is the only one that guarantees the summary was on
 * screen when they agreed — worth more evidentially than a bare checkbox.
 */

export function TermsAgreement({
  accepted,
  onAcceptedChange,
}: {
  accepted: boolean;
  onAcceptedChange: (next: boolean) => void;
}) {
  const [open, setOpen] = useState(false);
  const checkboxId = useId();
  const triggerRef = useRef<HTMLButtonElement>(null);

  const close = useCallback(() => {
    setOpen(false);
    // Send focus back to the link that opened it, or the reader is dumped at
    // the top of the document with no idea where they were.
    triggerRef.current?.focus();
  }, []);

  const acceptFromModal = useCallback(() => {
    onAcceptedChange(true);
    close();
  }, [close, onAcceptedChange]);

  return (
    <>
      {/* The server re-checks this; the input is what carries it across. */}
      <input type="hidden" name="terms_accepted" value={accepted ? "yes" : ""} />

      <div className="flex items-start gap-3 rounded-xl border border-white/10 bg-white/4 px-3.5 py-3">
        <input
          id={checkboxId}
          type="checkbox"
          checked={accepted}
          onChange={(e) => onAcceptedChange(e.target.checked)}
          className="peer sr-only"
        />
        <label
          htmlFor={checkboxId}
          className={cn(
            "mt-0.5 grid h-5 w-5 shrink-0 cursor-pointer place-items-center rounded-md border transition-colors",
            "border-brand-300/30 bg-abyss/60 text-transparent",
            "peer-checked:border-brand-400 peer-checked:bg-brand-500 peer-checked:text-ink-on-accent",
            "peer-focus-visible:ring-4 peer-focus-visible:ring-brand-400/25",
          )}
        >
          <Check className="h-3.5 w-3.5" strokeWidth={3.5} />
        </label>

        <p className="text-sm leading-relaxed text-ink-muted">
          {/* The age claim lives with the birthdate picker now, which actually
              verifies it — repeating it here would be a second, weaker assertion
              of something already established. */}
          <label htmlFor={checkboxId} className="cursor-pointer">
            I&apos;ve read and agree to the{" "}
          </label>
          <button
            ref={triggerRef}
            type="button"
            onClick={() => setOpen(true)}
            className="font-semibold text-brand-300 underline decoration-brand-400/40 underline-offset-2 transition-colors hover:text-brand-200 hover:decoration-brand-300"
          >
            Terms of Service
          </button>
          <label htmlFor={checkboxId} className="cursor-pointer">
            .
          </label>
        </p>
      </div>

      {open && createPortal(<TermsDialog onClose={close} onAccept={acceptFromModal} />, document.body)}
    </>
  );
}

function TermsDialog({ onClose, onAccept }: { onClose: () => void; onAccept: () => void }) {
  const dialogRef = useRef<HTMLDivElement>(null);
  const titleId = useId();

  // Lock the page behind the dialog, and restore whatever was there before —
  // the auth layout may already be managing overflow.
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

  // Move focus into the dialog so screen readers and the keyboard follow it.
  useEffect(() => {
    dialogRef.current?.focus();
  }, []);

  return (
    <div className="fixed inset-0 z-100 flex items-center justify-center p-4 sm:p-6">
      <div
        className="absolute inset-0 bg-abyss/82 backdrop-blur-sm"
        onClick={onClose}
        aria-hidden="true"
      />

      <motion.div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        initial={{ opacity: 0, y: 14, scale: 0.98 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ duration: 0.28, ease: [0.16, 1, 0.3, 1] }}
        className="glass-strong relative flex max-h-[85vh] w-full max-w-2xl flex-col overflow-hidden rounded-3xl outline-none"
      >
        {/* Header — stays put while the summary scrolls under it. */}
        <div className="flex items-start justify-between gap-4 border-b border-white/10 px-6 py-5 sm:px-8">
          <div>
            <span className="rule-label mb-2 block">Before you start levelling up</span>
            <h2 id={titleId} className="font-display text-2xl font-extrabold leading-tight">
              <span className="text-gradient">The short version</span>
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="-mr-1.5 -mt-1 grid h-9 w-9 shrink-0 place-items-center rounded-xl border border-white/10 bg-white/4 text-ink-muted transition-colors hover:border-brand-400/40 hover:bg-white/8 hover:text-brand-200"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-6 py-5 sm:px-8">
          <p className="mb-6 flex items-start gap-2.5 rounded-xl border border-brand-400/25 bg-brand-500/10 px-3.5 py-3 text-sm leading-relaxed text-ink-muted">
            <ScrollText className="mt-0.5 h-4 w-4 shrink-0 text-brand-300" />
            <span>
              This is the short version. The full{" "}
              <Link
                href="/terms"
                target="_blank"
                className="font-semibold text-brand-300 underline decoration-brand-400/40 underline-offset-2 hover:text-brand-200"
              >
                Terms of Service
              </Link>{" "}
              is what actually governs your account — please read it.
            </span>
          </p>

          <ul className="space-y-5">
            {TERMS_SUMMARY.map(({ icon: Icon, title, body }) => (
              <li key={title} className="flex gap-3.5">
                <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-brand-500/15 text-brand-300 ring-1 ring-brand-400/25">
                  <Icon className="h-4 w-4" />
                </span>
                <div className="min-w-0">
                  <h3 className="font-display text-[0.95rem] font-bold leading-snug text-ink">
                    {title}
                  </h3>
                  <p className="mt-1 text-sm leading-relaxed text-ink-muted">{body}</p>
                </div>
              </li>
            ))}
          </ul>
        </div>

        {/* Footer — the accept path, always reachable without scrolling back. */}
        <div className="flex flex-col-reverse gap-3 border-t border-white/10 px-6 py-4 sm:flex-row sm:items-center sm:justify-end sm:px-8">
          <button
            type="button"
            onClick={onClose}
            className="btn-ghost h-11 rounded-xl px-5 text-sm font-semibold"
          >
            Close
          </button>
          <button
            type="button"
            onClick={onAccept}
            className="btn-primary flex h-11 items-center justify-center gap-2 rounded-xl px-6 text-sm tracking-wide"
          >
            <Check className="h-4 w-4" strokeWidth={3} />
            I&apos;ve read this — I agree
          </button>
        </div>
      </motion.div>
    </div>
  );
}
