import type { usePlannerMembers } from "../usePlannerChannels";
import type { RaidCharacter, RaidPlayer, RaidRole } from "@/shared/planner";
import type { ApiPlayerEntry } from "@/shared/types";
import type { PlannerActions } from "../PlannerControls";

export type RosterProps = PlannerActions & {
    directory: ReturnType<typeof usePlannerMembers>;
    players: RaidPlayer[];
    suggestions: Pick<ApiPlayerEntry, "playerName" | "classId">[];
};

export type EditorCharacter = Omit<RaidCharacter, "roles"> & { key: number; roles: RaidRole[] };
