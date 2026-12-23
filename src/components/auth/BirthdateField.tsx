"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { CakeSlice, ChevronDown, Lock, ShieldCheck, TriangleAlert } from "lucide-react";
import { UnderageModal } from "./UnderageModal";
import {
  MINIMUM_AGE,
  checkAge,
  daysInMonth,
  toISODate,
  type AgeCheck,
  type BirthdateParts,
} from "@/lib/age";
import { cn } from "@/lib/utils";

/**
 * Date-of-birth picker and age gate for signup.
 *
 * THREE SELECTS, NOT A DATE INPUT
 * `<input type="date">` renders a different widget in every browser, defaults
 * to the current month (so reaching 1998 is ~300 clicks of a chevron), and on
 * some platforms can't be typed into at all. Three selects are predictable
 * everywhere and, on a phone, become the OS wheel picker — which is the right
 * control for a value 25 years back.
 *
 * NOTHING HERE IS PERSISTED
 * The birthdate exists in this component's state and travels once, to the
 * server action, which turns it into a yes/no and drops it. It is never written
 * to the database and never appears on a profile. See lib/age.ts for why.
 *
 * The live verdict is a courtesy, not the enforcement — `signUp` recomputes it.
 */

const MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

/** easeOutExpo — matches the landing page's stat counters, fast then settling. */
function useAnimatedNumber(target: number) {
  const [display, setDisplay] = useState(target);
  const frame = useRef(0);

  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setDisplay(target);
      return;
    }

    const from = display;
    const delta = target - from;
    if (delta === 0) return;

    const start = performance.now();
    const duration = 620;

    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / duration);
      const eased = t === 1 ? 1 : 1 - Math.pow(2, -10 * t);
      setDisplay(Math.round(from + delta * eased));
      if (t < 1) frame.current = requestAnimationFrame(tick);
    };
    frame.current = requestAnimationFrame(tick);

    return () => cancelAnimationFrame(frame.current);
    // Re-running on `display` would restart the animation every frame.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [target]);

  return display;
}

function Picker({
  label,
  value,
  onChange,
  children,
  className,
  invalid,
}: {
  label: string;
  value: string;
  onChange: (next: string) => void;
  children: React.ReactNode;
  className?: string;
  invalid?: boolean;
}) {
  return (
    <label className={cn("relative block", className)}>
      <span className="mb-1.5 block font-display text-[0.62rem] font-bold uppercase tracking-widest text-ink-faint">
        {label}
      </span>
      <div className="relative">
        <select
          value={value}
          onChange={(e) => onChange(e.target.value)}
          aria-label={label}
          className={cn(
            "field h-[3.1rem] cursor-pointer appearance-none py-0 pr-9 font-semibold",
            !value && "text-ink-faint",
            invalid && "border-danger/60!",
          )}
        >
          {children}
        </select>
        <ChevronDown className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-faint" />
      </div>
    </label>
  );
}

export function BirthdateField({
  onVerifiedChange,
}: {
  /** Fires with the ISO date once the age clears the bar, null otherwise. */
  onVerifiedChange: (isoDate: string | null) => void;
}) {
  const [parts, setParts] = useState<Partial<BirthdateParts>>({});
  const [dismissedFor, setDismissedFor] = useState<string | null>(null);

  const currentYear = new Date().getFullYear();
  const years = useMemo(
    () => Array.from({ length: 101 }, (_, i) => currentYear - i),
    [currentYear],
  );

  const verdict: AgeCheck = checkAge(parts);
  const isVerified = verdict.status === "ok";

  // The picker is complete and under age — show the gate unless it was just
  // dismissed for this exact date (dismissing clears the date anyway, but the
  // key guards against the modal flashing back during the clearing render).
  const underageKey =
    verdict.status === "underage" ? `${parts.year}-${parts.month}-${parts.day}` : null;
  const showUnderage = underageKey !== null && underageKey !== dismissedFor;

  useEffect(() => {
    onVerifiedChange(
      isVerified ? toISODate(parts as BirthdateParts) : null,
    );
    // `onVerifiedChange` is recreated by the parent each render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isVerified, parts.year, parts.month, parts.day]);

  const update = (key: keyof BirthdateParts) => (raw: string) => {
    const next = raw ? Number(raw) : undefined;
    setParts((prev) => {
      const merged = { ...prev, [key]: next };

      // Switching to a shorter month strands a day that no longer exists —
      // drop it rather than submitting 31 February.
      if (merged.year && merged.month && merged.day) {
        if (merged.day > daysInMonth(merged.year, merged.month)) merged.day = undefined;
      }
      return merged;
    });
  };

  const dayCount = parts.year && parts.month ? daysInMonth(parts.year, parts.month) : 31;

  return (
    <div>
      <div className="mb-2 flex items-center justify-between gap-3">
        <span className="font-display text-[0.72rem] font-bold uppercase tracking-widest text-ink-muted">
          Date of birth
        </span>
        <span className="inline-flex items-center gap-1.5 rounded-pill border border-white/10 bg-white/4 px-2.5 py-1 text-[0.63rem] font-semibold text-ink-faint">
          <Lock className="h-3 w-3" />
          Never stored
        </span>
      </div>

      <div className="grid grid-cols-[1.35fr_0.8fr_1fr] gap-2.5">
        <Picker label="Month" value={parts.month?.toString() ?? ""} onChange={update("month")}>
          <option value="" className="bg-abyss text-ink-faint">Month</option>
          {MONTHS.map((name, i) => (
            <option key={name} value={i + 1} className="bg-abyss text-ink">
              {name}
            </option>
          ))}
        </Picker>

        <Picker label="Day" value={parts.day?.toString() ?? ""} onChange={update("day")}>
          <option value="" className="bg-abyss text-ink-faint">Day</option>
          {Array.from({ length: dayCount }, (_, i) => i + 1).map((d) => (
            <option key={d} value={d} className="bg-abyss text-ink">
              {d}
            </option>
          ))}
        </Picker>

        <Picker label="Year" value={parts.year?.toString() ?? ""} onChange={update("year")}>
          <option value="" className="bg-abyss text-ink-faint">Year</option>
          {years.map((y) => (
            <option key={y} value={y} className="bg-abyss text-ink">
              {y}
            </option>
          ))}
        </Picker>
      </div>

      <Readout verdict={verdict} />

      <AnimatePresence>
        {showUnderage && verdict.status === "underage" && (
          <UnderageModal
            age={verdict.age}
            onClose={() => {
              setDismissedFor(underageKey);
              setParts({});
            }}
          />
        )}
      </AnimatePresence>
    </div>
  );
}

/** The strip under the pickers. One row, four possible faces. */
function Readout({ verdict }: { verdict: AgeCheck }) {
  const age = verdict.status === "ok" ? verdict.age : 0;
  const shown = useAnimatedNumber(age);

  const tone =
    verdict.status === "ok"
      ? "border-success/30 bg-success/8"
      : verdict.status === "incomplete"
        ? "border-white/10 bg-white/4"
        : "border-danger/35 bg-danger/8";

  return (
    <div
      className={cn(
        "mt-3 flex min-h-[3.25rem] items-center gap-3 rounded-xl border px-3.5 py-2.5 transition-colors duration-300",
        tone,
      )}
      aria-live="polite"
    >
      <AnimatePresence mode="wait" initial={false}>
        {verdict.status === "ok" ? (
          <motion.div
            key="ok"
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.22 }}
            className="flex w-full items-center gap-3"
          >
            <motion.span
              initial={{ scale: 0.4 }}
              animate={{ scale: 1 }}
              transition={{ type: "spring", stiffness: 500, damping: 20 }}
              className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-success/15 text-success ring-1 ring-success/35"
            >
              <ShieldCheck className="h-4 w-4" />
            </motion.span>

            <span className="flex items-baseline gap-1.5">
              <span className="text-gradient-exp font-display text-2xl font-extrabold leading-none tabular-nums">
                {shown}
              </span>
              <span className="text-sm font-semibold text-ink-muted">years old</span>
            </span>

            <span className="ml-auto hidden shrink-0 items-center gap-1.5 rounded-pill border border-success/30 bg-success/10 px-2.5 py-1 text-[0.63rem] font-bold uppercase tracking-wider text-success sm:inline-flex">
              Verified
            </span>
          </motion.div>
        ) : (
          <motion.div
            key={verdict.status}
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.22 }}
            className="flex w-full items-center gap-3"
          >
            <span
              className={cn(
                "grid h-8 w-8 shrink-0 place-items-center rounded-lg ring-1",
                verdict.status === "incomplete"
                  ? "bg-white/5 text-ink-faint ring-white/10"
                  : "bg-danger/15 text-danger ring-danger/35",
              )}
            >
              {verdict.status === "incomplete" ? (
                <CakeSlice className="h-4 w-4" />
              ) : (
                <TriangleAlert className="h-4 w-4" />
              )}
            </span>

            <p className="text-sm leading-snug text-ink-muted">
              {verdict.status === "incomplete" &&
                `You must be ${MINIMUM_AGE} or older to join EXPoints.`}
              {verdict.status === "invalid" && "That date doesn't exist — check the day."}
              {verdict.status === "impossible" && "That date can't be right. Check the year."}
              {verdict.status === "underage" && "You're not old enough to create an account."}
            </p>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
