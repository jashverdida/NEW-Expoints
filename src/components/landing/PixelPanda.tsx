"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { EYES, EYE_SIZE, GRID_H, GRID_W, PALETTE, PANDA_RUNS } from "./pandaSprite";

/**
 * The EXPoints panda — an interactive pixel-art mascot for the landing hero.
 *
 *  - Its eyes follow the pointer (and wander on their own on touch screens).
 *  - It blinks.
 *  - Press it: it hops, grins, flashes its controller and drops "+5 EXP".
 *  - Five presses fill its EXP bar: LEVEL UP, and the shades come out.
 *
 * Rendering cost is deliberately tiny. The sprite is ~340 static rects that
 * never re-render; only the eye overlay, the light bar and the HUD change, and
 * state only updates when something visibly changes (a pointer move that keeps
 * the pupils where they are does nothing).
 */

const EXP_PER_PRESS = 5;
const PRESSES_PER_LEVEL = 5;
const EXP_PER_LEVEL = EXP_PER_PRESS * PRESSES_PER_LEVEL;

type Look = { dx: -1 | 0 | 1; dy: -1 | 0 | 1 };
type Pop = { id: number; x: number; kind: "exp" | "level" };
type Spark = { id: number; dx: number; dy: number; color: string; delay: number };

const SPARK_COLORS = [PALETTE["1"], PALETTE["2"], PALETTE["3"], PALETTE["4"], PALETTE.L, "#ffffff"];

// The sprite never changes, so build its JSX once at module load.
const SPRITE = PANDA_RUNS.map((r, i) => (
  <rect key={i} x={r.x} y={r.y} width={r.w} height={1} fill={PALETTE[r.c]} />
));

function prefersReducedMotion() {
  if (typeof window === "undefined") return false;
  return (
    window.matchMedia("(prefers-reduced-motion: reduce)").matches ||
    document.querySelector('[data-motion="reduced"]') !== null
  );
}

export function PixelPanda({ className }: { className?: string }) {
  const rootRef = useRef<HTMLButtonElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const idRef = useRef(0);
  const lastPointer = useRef(0);

  const [look, setLook] = useState<Look>({ dx: 0, dy: 0 });
  const [blink, setBlink] = useState(false);
  const [happy, setHappy] = useState(false);
  const [flash, setFlash] = useState(false);
  const [shades, setShades] = useState(false);
  const [exp, setExp] = useState(0); // total EXP earned this visit
  const [pops, setPops] = useState<Pop[]>([]);
  const [sparks, setSparks] = useState<Spark[]>([]);
  const [touched, setTouched] = useState(false);
  const [announce, setAnnounce] = useState("");

  const level = 1 + Math.floor(exp / EXP_PER_LEVEL);
  const into = exp % EXP_PER_LEVEL;

  const timers = useRef<number[]>([]);
  const later = useCallback((fn: () => void, ms: number) => {
    const t = window.setTimeout(() => {
      timers.current = timers.current.filter((x) => x !== t);
      fn();
    }, ms);
    timers.current.push(t);
  }, []);
  useEffect(() => () => timers.current.forEach(clearTimeout), []);

  // ── Eyes follow the pointer ────────────────────────────────────────────
  useEffect(() => {
    let frame = 0;
    let last: PointerEvent | null = null;

    const update = () => {
      frame = 0;
      const el = rootRef.current;
      if (!el || !last) return;
      const r = el.getBoundingClientRect();
      // Aim from roughly between the eyes, not the centre of the whole body.
      const ex = r.left + r.width / 2;
      const ey = r.top + r.height * 0.37;
      const vx = last.clientX - ex;
      const vy = last.clientY - ey;
      const dead = r.width * 0.12;
      const next: Look = {
        dx: Math.abs(vx) < dead ? 0 : vx < 0 ? -1 : 1,
        dy: Math.abs(vy) < dead ? 0 : vy < 0 ? -1 : 1,
      };
      setLook((prev) => (prev.dx === next.dx && prev.dy === next.dy ? prev : next));
    };

    const onMove = (e: PointerEvent) => {
      if (e.pointerType !== "mouse") return; // touch gets the idle wander instead
      lastPointer.current = performance.now();
      last = e;
      if (!frame) frame = requestAnimationFrame(update);
    };

    window.addEventListener("pointermove", onMove, { passive: true });
    return () => {
      window.removeEventListener("pointermove", onMove);
      cancelAnimationFrame(frame);
    };
  }, []);

  // ── Idle: glance around when nobody is steering ────────────────────────
  useEffect(() => {
    const spots: Look[] = [
      { dx: 0, dy: 0 },
      { dx: -1, dy: 0 },
      { dx: 1, dy: 0 },
      { dx: -1, dy: 1 },
      { dx: 1, dy: -1 },
      { dx: 0, dy: 0 },
    ];
    let t = 0;
    const tick = () => {
      if (performance.now() - lastPointer.current > 4000 && !document.hidden) {
        setLook(spots[Math.floor(Math.random() * spots.length)]);
      }
      t = window.setTimeout(tick, 1800 + Math.random() * 2200);
    };
    t = window.setTimeout(tick, 2500);
    return () => clearTimeout(t);
  }, []);

  // ── Blink, with the occasional double-blink ────────────────────────────
  useEffect(() => {
    let t = 0;
    let alive = true;
    const set = (v: boolean, ms: number) => window.setTimeout(() => alive && setBlink(v), ms);
    const schedule = () => {
      t = window.setTimeout(() => {
        if (!document.hidden) {
          setBlink(true);
          set(false, 130);
          if (Math.random() < 0.25) {
            set(true, 260);
            set(false, 390);
          }
        }
        schedule();
      }, 2600 + Math.random() * 3400);
    };
    schedule();
    return () => {
      alive = false;
      clearTimeout(t);
    };
  }, []);

  // ── Press ──────────────────────────────────────────────────────────────
  const press = () => {
    const reduced = prefersReducedMotion();
    setTouched(true);

    const nextExp = exp + EXP_PER_PRESS;
    const levelled = Math.floor(nextExp / EXP_PER_LEVEL) > Math.floor(exp / EXP_PER_LEVEL);
    setExp(nextExp);

    setHappy(true);
    setFlash(true);
    later(() => setFlash(false), 220);
    later(() => setHappy(false), levelled ? 1400 : 650);

    const id = ++idRef.current;
    const pop: Pop = { id, x: 30 + Math.random() * 40, kind: levelled ? "level" : "exp" };
    setPops((p) => [...p.slice(-4), pop]);
    later(() => setPops((p) => p.filter((q) => q.id !== id)), levelled ? 1700 : 1000);

    if (!reduced) {
      bodyRef.current?.animate(
        [
          { transform: "translateY(0) scale(1, 1)" },
          { transform: "translateY(0) scale(1.06, 0.92)", offset: 0.14 },
          { transform: "translateY(-9%) scale(0.96, 1.05)", offset: 0.45 },
          { transform: "translateY(0) scale(1.05, 0.95)", offset: 0.8 },
          { transform: "translateY(0) scale(1, 1)" },
        ],
        { duration: levelled ? 620 : 420, easing: "cubic-bezier(.3,.7,.4,1)" },
      );

      const count = levelled ? 16 : 7;
      const burst: Spark[] = Array.from({ length: count }, (_, i) => {
        const angle = (i / count) * Math.PI * 2 + Math.random() * 0.6;
        const dist = (levelled ? 120 : 70) + Math.random() * 40;
        return {
          id: ++idRef.current,
          dx: Math.round(Math.cos(angle) * dist),
          dy: Math.round(Math.sin(angle) * dist * 0.8 - 20),
          color: SPARK_COLORS[(i + id) % SPARK_COLORS.length],
          delay: Math.round(Math.random() * 60),
        };
      });
      setSparks((s) => [...s.slice(-24), ...burst]);
      const ids = new Set(burst.map((b) => b.id));
      later(() => setSparks((s) => s.filter((b) => !ids.has(b.id))), 900);
    }

    if (levelled) {
      setShades(true);
      setAnnounce(`Level up! The panda reached level ${level + 1}.`);
      later(() => setShades(false), 4500);
    }
  };

  // ── Face overlay ───────────────────────────────────────────────────────
  const eyes = EYES.map(({ x, y }, i) => {
    if (blink || happy) {
      // Cover the white, then draw either a closed lid or a ^ grin.
      return (
        <g key={i}>
          <rect x={x} y={y} width={EYE_SIZE} height={EYE_SIZE} fill={PALETTE.B} />
          {happy ? (
            <>
              <rect x={x} y={y + 2} width={1} height={1} fill={PALETTE.e} />
              <rect x={x + 1} y={y + 1} width={2} height={1} fill={PALETTE.e} />
              <rect x={x + 3} y={y + 2} width={1} height={1} fill={PALETTE.e} />
            </>
          ) : (
            <rect x={x} y={y + 2} width={EYE_SIZE} height={1} fill={PALETTE.w} />
          )}
        </g>
      );
    }
    return (
      // 2×2 pupil in a 4×4 eye: offset 1 is dead centre, 0 and 2 look aside.
      <g key={i}>
        <rect x={x + 1 + look.dx} y={y + 1 + look.dy} width={2} height={2} fill={PALETTE.N} />
        <rect x={x + 1 + look.dx} y={y + 1 + look.dy} width={1} height={1} fill={PALETTE.b} />
      </g>
    );
  });

  return (
    <button
      ref={rootRef}
      type="button"
      onClick={press}
      aria-label={`Pixel panda, level ${level}. Press to give it ${EXP_PER_PRESS} EXP.`}
      className={
        "group relative block cursor-pointer select-none touch-manipulation rounded-[2rem] outline-none focus-visible:ring-2 focus-visible:ring-brand-300/70 focus-visible:ring-offset-4 focus-visible:ring-offset-transparent " +
        (className ?? "")
      }
      style={{ WebkitTapHighlightColor: "transparent" }}
    >
      <span className="sr-only" aria-live="polite">
        {announce}
      </span>

      {/* Ground shadow, so the hop reads as leaving the floor. */}
      <span
        aria-hidden="true"
        className="panda-shadow pointer-events-none absolute bottom-[1.5%] left-1/2 h-[5%] w-[52%] -translate-x-1/2 rounded-[50%] bg-black/45"
      />

      <div ref={bodyRef} className="relative origin-bottom" aria-hidden="true">
        <div className="panda-idle transition-transform duration-300 ease-out group-hover:-translate-y-1">
          <svg
            viewBox={`0 0 ${GRID_W} ${GRID_H}`}
            width="100%"
            shapeRendering="crispEdges"
            className="block h-auto w-full overflow-visible drop-shadow-[0_18px_30px_rgba(0,0,0,0.5)]"
          >
            {SPRITE}
            {eyes}

            {/* Controller light bar — flashes on every press. */}
            <rect
              x={20}
              y={30}
              width={2}
              height={1}
              fill={flash ? "#ffffff" : PALETTE.L}
              className={flash ? "" : "panda-lightbar"}
            />

            {/* Level-up shades: drop in from above, sit for a few seconds. */}
            <g
              className="transition-[transform,opacity] duration-300 ease-out"
              style={{
                transform: shades ? "translateY(0)" : "translateY(-6px)",
                opacity: shades ? 1 : 0,
              }}
            >
              <rect x={12} y={14} width={6} height={4} fill={PALETTE.K} />
              <rect x={22} y={14} width={6} height={4} fill={PALETTE.K} />
              <rect x={18} y={14} width={4} height={1} fill={PALETTE.K} />
              <rect x={10} y={14} width={2} height={1} fill={PALETTE.K} />
              <rect x={28} y={14} width={2} height={1} fill={PALETTE.K} />
              <rect x={13} y={15} width={2} height={1} fill={PALETTE.L} />
              <rect x={13} y={16} width={1} height={1} fill={PALETTE.H} />
              <rect x={23} y={15} width={2} height={1} fill={PALETTE.L} />
              <rect x={23} y={16} width={1} height={1} fill={PALETTE.H} />
            </g>
          </svg>
        </div>
      </div>

      {/* Pixel confetti. */}
      <span aria-hidden="true" className="pointer-events-none absolute left-1/2 top-[62%]">
        {sparks.map((s) => (
          <span
            key={s.id}
            className="pixel-spark absolute block h-2 w-2 sm:h-2.5 sm:w-2.5"
            style={
              {
                background: s.color,
                boxShadow: `0 0 8px ${s.color}`,
                "--dx": `${s.dx}px`,
                "--dy": `${s.dy}px`,
                animationDelay: `${s.delay}ms`,
              } as React.CSSProperties
            }
          />
        ))}
      </span>

      {/* Floating "+5 EXP" / "LEVEL UP!" */}
      <span aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-[6%]">
        {pops.map((p) => (
          <span
            key={p.id}
            className={
              "font-pixel absolute whitespace-nowrap " +
              (p.kind === "level"
                ? "exp-pop-level left-1/2 text-sm text-exp sm:text-base"
                : "exp-pop text-[0.7rem] text-exp sm:text-xs")
            }
            style={p.kind === "exp" ? { left: `${p.x}%` } : undefined}
          >
            {p.kind === "level" ? "LEVEL UP!" : `+${EXP_PER_PRESS} EXP`}
          </span>
        ))}
      </span>

      {/* Nameplate HUD — the same EXP bar language as the rest of the site. */}
      <span
        aria-hidden="true"
        className="absolute -bottom-3 left-1/2 flex -translate-x-1/2 items-center gap-2.5 whitespace-nowrap rounded-xl border border-brand-300/20 bg-void/80 px-3 py-2 shadow-[0_10px_30px_-10px_rgba(0,0,0,0.8)]"
      >
        <span className="font-pixel text-[0.55rem] leading-none text-brand-100 sm:text-[0.6rem]">
          LV {level}
        </span>
        <span className="relative block h-2 w-20 overflow-hidden bg-void ring-1 ring-brand-300/25 sm:w-24">
          <span
            className="absolute inset-y-0 left-0 bg-exp transition-[width] duration-300 ease-out"
            style={{ width: `${(into / EXP_PER_LEVEL) * 100}%` }}
          />
          {/* Pixel segment ticks. */}
          <span className="absolute inset-0 bg-[repeating-linear-gradient(90deg,transparent_0_calc(20%-1px),rgba(4,6,15,0.9)_calc(20%-1px)_20%)]" />
        </span>
        <span className="font-pixel text-[0.55rem] leading-none text-ink-muted sm:text-[0.6rem]">
          {touched ? `${into}/${EXP_PER_LEVEL}` : "TAP ME"}
        </span>
      </span>
    </button>
  );
}
