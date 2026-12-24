import type { ApiResponse } from "./types";
import type { ClassId } from "./wow";

export const raidRoles = ["tank", "dps", "heal"] as const;
export type RaidRole = (typeof raidRoles)[number];
export const attendanceStatuses = ["absent", "attended", "benched", "none"] as const;
export type AttendanceStatus = (typeof attendanceStatuses)[number];

export type RaidCharacter = {
    id: string;
    name: string;
    classId: ClassId;
    /** The first role is required and is the main role. Remaining roles are optional offspecs. */
    roles: RaidRole[];
    main: boolean;
};

export type RaidPlayer = { id: number; revision: number; characters: RaidCharacter[] };
export type AttendanceEntry = {
    revision: number;
    day: string;
    playerId: number;
    status: AttendanceStatus;
    characterId: string | null;
    characterName: string | null;
    note: string;
};
export type RaidSlot = {
    position: number;
    playerId: number;
    characterId: string;
    name: string;
    classId: ClassId;
    roles: RaidRole[];
    mainName: string | null;
    role: RaidRole;
};

// Reserve all eight groups even when fewer are visible. Slot positions are unsigned TINYINTs.
export const benchStart = 8 * 5;
export const maxSlotPosition = 255;

export function benchPositions(slots: RaidSlot[]): number[] {
    const positions = slots
        .map((slot) => slot.position)
        .filter((position) => position >= benchStart)
        .sort((a, b) => a - b);
    // Keep occupied positions stable for concurrent edits. Only the empty slot exists locally.
    let empty = (positions.at(-1) ?? benchStart - 1) + 1;
    if (empty > maxSlotPosition) {
        empty = benchStart;
        while (positions.includes(empty)) empty++;
    }
    if (empty <= maxSlotPosition) positions.push(empty);
    return positions;
}

export type SlotEdit = {
    position: number;
    before: Pick<RaidSlot, "characterId" | "role"> | null;
    after: Pick<RaidSlot, "characterId" | "role"> | null;
};
export type RaidSetup = {
    id: number;
    revision: number;
    title: string;
    day: string;
    groupCount: number;
    locked: boolean;
    slots: RaidSlot[];
};
export type PlannerData = ApiResponse & {
    revision: number;
    players: RaidPlayer[];
    days: string[];
    attendance: AttendanceEntry[];
    setups: RaidSetup[];
};
export type PlannerChanges = {
    player?: RaidPlayer;
    deletedPlayer?: number;
    day?: string;
    addedDays?: string[];
    deletedDay?: string;
    attendance?: AttendanceEntry[];
    clearedCell?: { day: string; playerId: number };
    setup?: RaidSetup;
    deletedSetup?: number;
};
export type PlannerUpdate = { revision: number; changes: PlannerChanges };
export type PlannerResult = ApiResponse & PlannerUpdate & { id?: number; notice?: string };
