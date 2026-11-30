// A view that shows an age or a count of seconds renders again every second while it is `active`
// (DIPO-546): the Floor's `now` lines and the chat's working line.

import type { Clock } from "@dipsaus-orchestrator/contract";
import { useEffect, useState } from "react";

/** Renders again every second while `active`. */
export function useTick(clock: Clock, active: boolean): void {
  const [, setTick] = useState(0);
  useEffect(() => {
    if (!active) return;
    let handle = clock.setTimeout(function tick() {
      setTick((n) => n + 1);
      handle = clock.setTimeout(tick, 1_000);
    }, 1_000);
    return () => clock.clearTimeout(handle);
  }, [clock, active]);
}
