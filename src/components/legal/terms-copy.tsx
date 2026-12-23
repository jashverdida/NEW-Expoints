import {
  AlertTriangle,
  Coins,
  Gavel,
  Globe,
  MessageSquare,
  PenLine,
  ShieldAlert,
  UserCheck,
  type LucideIcon,
} from "lucide-react";

/**
 * The plain-language summary of the Terms of Service.
 *
 * SINGLE SOURCE OF TRUTH — the signup modal and the /terms page both render
 * this array. If the two ever disagree about what a user agreed to, the one
 * they clicked through is the one that matters, so there is only ever one copy.
 *
 * This is a SUMMARY. It does not govern; the full Terms do. Every section here
 * has to stay true to its counterpart in the full document — when the full
 * text changes, change this in the same commit.
 */

// The age itself lives in lib/age.ts, next to the maths that enforces it — the
// server action needs the number and has no business importing icon components.
import { MINIMUM_AGE } from "@/lib/age";

export type TermsSection = {
  icon: LucideIcon;
  title: string;
  body: string;
};

export const TERMS_SUMMARY: TermsSection[] = [
  {
    icon: UserCheck,
    title: `You need to be at least ${MINIMUM_AGE}`,
    body: `EXPoints is ${MINIMUM_AGE}+ only. We ask for your date of birth at signup to check — we don't store it and it never appears on your profile. If we find out an account is underage, we'll remove it.`,
  },
  {
    icon: PenLine,
    title: "Your reviews stay yours",
    body: "You own what you write and upload. You're just giving us permission to host it, show it, and format it so EXPoints works — worldwide, free, for as long as we run the service. Post only what you have the right to post.",
  },
  {
    icon: Globe,
    title: "Everything you post is public",
    body: "Discover is open to the internet and indexed by search engines. Assume anything you publish is permanent and findable, even after you delete your account. If you delete, we cut your name off your old posts — we don't always delete the posts themselves, because they're woven into other people's threads and into game scores.",
  },
  {
    icon: MessageSquare,
    title: "Review hard, but review honest",
    body: "Tear a game apart if it deserves it. Don't make things up about real people, don't harass anyone, don't post illegal or sexual content, and don't organise review-bombing campaigns.",
  },
  {
    icon: ShieldAlert,
    title: "Don't game the EXP system",
    body: "No alt accounts, no vote rings, no scripts, no scraping. We can see it, and we'll reverse it.",
  },
  {
    icon: Coins,
    title: "EXP isn't money",
    body: "Your EXP, level, rank and leaderboard spot have no cash value, aren't property, can't be sold or transferred, and we can recalculate or reset them — to undo manipulation or fix a bug. Losing EXP isn't a loss we compensate.",
  },
  {
    icon: Gavel,
    title: "We moderate",
    body: "We can hide posts, remove content and ban accounts. If you think we got it wrong, there's an appeal route.",
  },
  {
    icon: AlertTriangle,
    title: 'EXPoints is provided "as is"',
    body: "It's a free service on infrastructure we don't own. We don't promise uptime, backups, or that nothing will ever break.",
  },
];
