"use client";

import { useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import { markNotificationsRead } from "@/lib/actions";

/**
 * Opening the notifications page reads them, the way every inbox works.
 *
 * The page still renders this visit's unread highlights (they were fetched
 * before this runs); the refresh then clears the badge on the bell, which
 * lives in the persistent layout and wouldn't otherwise hear about it.
 */
export function MarkReadOnView({ enabled }: { enabled: boolean }) {
  const router = useRouter();
  const done = useRef(false);

  useEffect(() => {
    if (!enabled || done.current) return;
    done.current = true;
    void markNotificationsRead().then((result) => {
      if (result.ok) router.refresh();
    });
  }, [enabled, router]);

  return null;
}
