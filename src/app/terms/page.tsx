import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft, Construction } from "lucide-react";
import { Logo } from "@/components/ui/Logo";
import { TERMS_SUMMARY } from "@/components/legal/terms-copy";
import { MINIMUM_AGE } from "@/lib/age";

export const metadata: Metadata = {
  title: "Terms of Service",
  description: "The terms that govern your EXPoints account.",
};

/**
 * The public Terms of Service page.
 *
 * ⚠️ INCOMPLETE — this currently renders only the plain-language summary that
 * the signup modal shows. The full operative document has not been written
 * yet, and the banner below says so rather than letting the summary pass for
 * the real thing. A summary presented as the governing terms is worse than no
 * page at all: it invites reliance on clauses that don't exist.
 *
 * When the full text lands, it goes below the summary as numbered sections and
 * the banner comes out. Do not remove the banner before then.
 */
export default function TermsPage() {
  return (
    <div className="mx-auto w-full max-w-3xl px-4 py-10 sm:py-14">
      <div className="mb-8 flex items-center justify-between gap-4">
        <Logo className="text-xl" />
        <Link
          href="/register"
          className="inline-flex items-center gap-1.5 text-sm font-semibold text-ink-muted transition-colors hover:text-brand-200"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to sign up
        </Link>
      </div>

      <h1 className="font-display text-3xl font-extrabold leading-tight sm:text-4xl">
        <span className="text-gradient">Terms of Service</span>
      </h1>
      <p className="mt-2 text-sm text-ink-muted">
        The rules for using EXPoints. Minimum age {MINIMUM_AGE}.
      </p>

      <div
        role="status"
        className="mt-7 flex items-start gap-3 rounded-2xl border border-exp/30 bg-exp/10 px-4 py-3.5"
      >
        <Construction className="mt-0.5 h-4.5 w-4.5 shrink-0 text-exp" />
        <p className="text-sm leading-relaxed text-ink-muted">
          <strong className="font-semibold text-ink">This document is being finalised.</strong>{" "}
          What follows is the plain-language summary shown at signup. It explains our intent but is
          not the complete agreement — the full operative terms are still being drafted and
          reviewed. We&apos;ll publish them here before this notice comes down.
        </p>
      </div>

      <div className="glass mt-8 rounded-3xl p-6 sm:p-8">
        <h2 className="rule-label mb-6">Summary</h2>
        <ul className="space-y-6">
          {TERMS_SUMMARY.map(({ icon: Icon, title, body }) => (
            <li key={title} className="flex gap-4">
              <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-brand-500/15 text-brand-300 ring-1 ring-brand-400/25">
                <Icon className="h-4 w-4" />
              </span>
              <div className="min-w-0">
                <h3 className="font-display font-bold leading-snug text-ink">{title}</h3>
                <p className="mt-1 text-sm leading-relaxed text-ink-muted">{body}</p>
              </div>
            </li>
          ))}
        </ul>
      </div>

      <p className="mt-8 text-center text-xs text-ink-faint">
        Questions about these terms? Contact us at{" "}
        <span className="font-semibold text-ink-muted">[LEGAL CONTACT EMAIL]</span>.
      </p>
    </div>
  );
}
