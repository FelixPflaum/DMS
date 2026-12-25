import type { RaidCharacter, RaidSetup, RaidSlot, SlotEdit, DiscordPostAction, PlannerResult } from "@/shared/planner";
import type { PlannerActions } from "../usePlannerMutations";

import type { LivePlanner } from "../../../data/planner";

export type PoolChoice = { character: RaidCharacter; previous?: RaidSlot };

export type SpecTarget = { slot: RaidSlot; x: number; y: number };

export type DragSource = PoolChoice | { slot: SlotEdit };

type SetupView = PlannerActions & { channels: Map<string, string>; channelWarning: React.ReactNode };

export type SetupListProps = SetupView & Pick<LivePlanner, "attendance" | "setups" | "defaultSetupTime">;

export type EditorProps = SetupView &
    Pick<LivePlanner, "attendance" | "players"> & {
        admin: boolean;
        setup: RaidSetup;
        loading: boolean;
        botReady: boolean;
    };

export type PostAction = (
    action: DiscordPostAction,
    confirmation?: string
) => Promise<PlannerResult | undefined> | undefined;

export type SetupActions = PlannerActions & { setup: RaidSetup };
export type SetupDetails = Pick<RaidSetup, "title" | "day" | "time" | "discordChannel">;
export type HeaderDraft = { original: SetupDetails; values: SetupDetails };
