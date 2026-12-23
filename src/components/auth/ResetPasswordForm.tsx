"use client";

import Link from "next/link";
import { useActionState, useState } from "react";
import { useFormStatus } from "react-dom";
import { CheckCircle2, Eye, EyeOff, KeyRound, Loader2 } from "lucide-react";
import { updatePassword } from "@/lib/actions";
import type { ActionResult } from "@/lib/types";

function Submit() {
  const { pending } = useFormStatus();
  return (
    <button
      type="submit"
      disabled={pending}
      className="btn-primary flex h-12 w-full items-center justify-center gap-2 rounded-xl disabled:opacity-70"
    >
      {pending ? <Loader2 className="h-4 w-4 animate-spin" /> : <KeyRound className="h-4 w-4" />}
      Save new password
    </button>
  );
}

export function ResetPasswordForm() {
  const [state, action] = useActionState<ActionResult | null, FormData>(updatePassword, null);
  // Controlled, so a validation error doesn't wipe what was typed — React 19
  // resets uncontrolled fields whenever a form action finishes.
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [show, setShow] = useState(false);

  if (state?.ok) {
    return (
      <div className="space-y-4 py-4 text-center">
        <CheckCircle2 className="mx-auto h-11 w-11 text-success" />
        <p className="text-sm leading-relaxed text-ink-muted">{state.message}</p>
        <Link
          href="/feed"
          className="btn-primary inline-flex h-11 items-center justify-center rounded-xl px-6"
        >
          Go to the feed
        </Link>
      </div>
    );
  }

  return (
    <form action={action} className="space-y-4">
      {state && !state.ok && (
        <p
          role="alert"
          className="rounded-xl border border-danger/40 bg-danger/12 px-3.5 py-3 text-sm text-rose-100"
        >
          {state.error}
          {/expired/i.test(state.error) && (
            <>
              {" "}
              <Link href="/forgot-password" className="font-semibold underline">
                Send a new link
              </Link>
            </>
          )}
        </p>
      )}

      {(
        [
          ["password", "New password", password, setPassword, "new-password"],
          ["confirm", "Confirm new password", confirm, setConfirm, "new-password"],
        ] as const
      ).map(([name, label, value, setValue, autoComplete]) => (
        <label key={name} className="block">
          <span className="mb-1.5 block font-display text-[0.72rem] font-bold uppercase tracking-widest text-ink-muted">
            {label}
          </span>
          <div className="relative">
            <input
              name={name}
              type={show ? "text" : "password"}
              required
              minLength={8}
              autoComplete={autoComplete}
              value={value}
              onChange={(e) => setValue(e.target.value)}
              className="field pr-11"
            />
            {name === "password" && (
              <button
                type="button"
                onClick={() => setShow((s) => !s)}
                aria-label={show ? "Hide passwords" : "Show passwords"}
                className="absolute right-2 top-1/2 grid h-8 w-8 -translate-y-1/2 place-items-center rounded-lg text-ink-faint transition-colors hover:text-ink"
              >
                {show ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            )}
          </div>
        </label>
      ))}

      <Submit />
    </form>
  );
}
