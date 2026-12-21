import { useEffect, useState } from "react";
import type { Visit } from "@/app/types";
import { computeParkRanks, type ParkRanks, type RankedPark } from "@/app/utils/parkRanks";

/**
 * The park's ranks for the visit on screen. The server already ranked the
 * latest visit (`serverRanks`); an older visit is ranked in the browser with
 * its own scores, so the "#n world" figures always belong to the score shown.
 */
export function useVisitRanks(
  parkId: number | undefined,
  visit: Visit | undefined,
  latestVisitId: number | undefined,
  serverRanks: ParkRanks | null,
): ParkRanks | null {
  const [olderRanks, setOlderRanks] = useState<{ visitId: number; ranks: ParkRanks | null } | null>(null);
  const isLatest = !visit || visit.id === latestVisitId;

  useEffect(() => {
    if (isLatest || parkId === undefined || !visit) return;
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch("/api/parks/ranked");
        const data = await res.json();
        const ranks = computeParkRanks((data.parks ?? []) as RankedPark[], parkId, visit as unknown as Record<string, unknown>);
        if (!cancelled) setOlderRanks({ visitId: visit.id, ranks });
      } catch {
        if (!cancelled) setOlderRanks({ visitId: visit.id, ranks: null });
      }
    })();
    return () => { cancelled = true; };
  }, [isLatest, parkId, visit]);

  if (isLatest) return serverRanks;
  // Until the older visit's ranks arrive, show none rather than the latest visit's.
  return olderRanks?.visitId === visit?.id ? olderRanks.ranks : null;
}
