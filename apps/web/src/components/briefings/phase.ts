import type { BriefingPhase } from "@shelby/core/site";

/** Цвет состояния брифинга в списке и карточке. */
export const PHASE_TONE: Record<BriefingPhase, string> = {
  approval: "text-amber-300",
  expired: "text-muted-foreground",
  scheduled: "text-foreground",
  running: "text-success",
  ended: "text-muted-foreground",
  rejected: "text-ems-foreground",
  cancelled: "text-muted-foreground",
};
