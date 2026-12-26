import type { Plan, PlanOp } from "@/app/lib/tripPlan";

// Everyone who has a trip open hears of a change the moment it is saved: the plan as it stands now,
// the changes that made it so (to show what moved), and who sent them (their own page knows already).
// Kept in this server's memory: with one server running, that reaches everybody. The pages also ask
// now and then by themselves, so a change that is not heard here is still seen a little later.

export type PlanNote = { rev: number; plan: Plan; ops: PlanOp[]; from: string };
type Hear = (note: PlanNote) => void;

const held = globalThis as unknown as { __tripPlanLive?: Map<number, Set<Hear>> };
const rooms = (held.__tripPlanLive ??= new Map<number, Set<Hear>>());
const MOST = 40;

/** Listens to a trip; gives back what stops the listening. Null when too many listen already. */
export function hearPlan(id: number, hear: Hear): (() => void) | null {
  let room = rooms.get(id);
  if (!room) rooms.set(id, (room = new Set()));
  if (room.size >= MOST) return null;
  room.add(hear);
  return () => { room.delete(hear); if (!room.size && rooms.get(id) === room) rooms.delete(id); };
}

export function tellPlan(id: number, note: PlanNote) {
  for (const hear of [...(rooms.get(id) ?? [])]) { try { hear(note); } catch { /* that one is gone */ } }
}
