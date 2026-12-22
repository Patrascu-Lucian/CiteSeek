import { useCallback, useEffect, useRef } from "react";
import { useRouter } from "next/navigation";

/**
 * Back restores the workspace as Next last rendered it, so changing what it
 * queries has to re-render it (ADR 041). On the way out rather than at once:
 * `/w/<id>` opens the newest conversation, which may no longer be the one on
 * screen, and a refresh that fails replaces the page.
 */
export function useRefreshOnLeaving(): () => void {
  const router = useRouter();
  const stale = useRef(false);
  const left = useRef(false);

  useEffect(() => {
    left.current = false;

    return () => {
      left.current = true;
      if (stale.current) router.refresh();
    };
  }, [router]);

  return useCallback(() => {
    stale.current = true;
    // The server answered after the reader had gone.
    if (left.current) router.refresh();
  }, [router]);
}
