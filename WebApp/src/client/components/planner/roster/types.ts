import type { usePlannerMembers } from "../usePlannerChannels";
import type { RaidCharacter, RaidPlayer } from "@/shared/planner";
import type { ApiPlayerEntry } from "@/shared/types";
import type { PlannerActions } from "../PlannerControls";

export type RosterProps = PlannerActions & {
    directory: ReturnType<typeof usePlannerMembers>;
    players: RaidPlayer[];
    suggestions: Pick<ApiPlayerEntry, "playerName" | "classId">[];
};

export type EditorCharacter = Omit<RaidCharacter, "specs"> & { key: number; specs: number[] };
