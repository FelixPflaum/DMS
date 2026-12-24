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
    roles: RaidRole[];
    main: boolean;
};

export type RaidPlayer = { id: number; revision: number; characters: RaidCharacter[] };
export type AttendanceEntry = {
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
    players: RaidPlayer[];
    days: string[];
    attendance: AttendanceEntry[];
    setups: RaidSetup[];
};
export type PlannerResult = ApiResponse & { id?: number; notice?: string };
