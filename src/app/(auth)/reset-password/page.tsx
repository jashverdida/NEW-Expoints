import type { Metadata } from "next";
import { ResetPasswordForm } from "@/components/auth/ResetPasswordForm";

export const metadata: Metadata = {
  title: "Choose a new password",
  robots: { index: false, follow: false },
};

/**
 * Landing page for the password-reset email.
 *
 * The emailed link goes through /auth/callback, which signs the user in, then
 * forwards here. Middleware bounces anyone without a session to /login, so an
 * expired or reused link ends up somewhere sensible.
 */
export default function ResetPasswordPage() {
  return (
    <div className="w-full max-w-md">
      <div className="mb-7 text-center">
        <h1 className="font-display text-3xl font-extrabold">
          <span className="text-gradient">Choose a new password</span>
        </h1>
        <p className="mt-2 text-sm text-ink-muted">
          At least 8 characters. You&apos;ll stay signed in.
        </p>
      </div>

      <div className="glass-strong animate-rise rounded-3xl p-6 sm:p-8">
        <ResetPasswordForm />
      </div>
    </div>
  );
}
