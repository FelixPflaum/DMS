import type { RaidCharacter, RaidSetup, RaidSlot, SlotEdit, DiscordPostAction, PlannerResult } from "@/shared/planner";
import type { PlannerActions } from "../PlannerControls";

import type { LivePlanner } from "../../../data/planner";

export type PoolChoice = { character: RaidCharacter; previous?: RaidSlot };

export type SpecTarget = { slot: RaidSlot; x: number; y: number };

export type DragSource = PoolChoice | { slot: SlotEdit };

type SetupActions = PlannerActions & { channels: Map<string, string>; channelWarning: React.ReactNode };

export type SetupListProps = SetupActions & Pick<LivePlanner, "attendance" | "setups" | "defaultSetupTime">;

export type EditorProps = SetupActions &
    Pick<LivePlanner, "attendance" | "players"> & {
        admin: boolean;
        selected: RaidSetup;
        loading: boolean;
        botReady: boolean;
    };

export type PostAction = (
    action: DiscordPostAction,
    confirmation?: string
) => Promise<PlannerResult | undefined> | undefined;

export type HeaderDraft = Pick<RaidSetup, "title" | "day" | "time" | "discordChannel"> & { original: RaidSetup };
