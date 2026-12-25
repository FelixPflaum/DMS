import type { ApiResponse } from "./types";
import type { ClassId } from "./wow";

export const GROUP_SIZE = 5;
export const MAX_GROUPS = 8;
export const MAX_CHARACTER_NAME_LENGTH = 25;
export const MAX_SETUP_TITLE_LENGTH = 120;
export const MAX_NOTE_LENGTH = 2000;
export const DEFAULT_SETUP_TIME = "20:00";

export function normalizeCharacterName(name: string): string {
    return name.trim().toLowerCase();
}

export function isDiscordPair(value: unknown): value is string {
    return typeof value === "string" && /^[1-9]\d{0,19}:[1-9]\d{0,19}$/.test(value);
}

export const raidRoles = ["tank", "dps", "heal"] as const;
export const classIcons: ReadonlySet<ClassId> = new Set([1, 2, 3, 4, 5, 7, 8, 9, 11]);
export type RaidRole = (typeof raidRoles)[number];
type PlannerServer = {
    serverId: string;
    serverName: string;
    serverIcon: string | null;
};
export type PlannerDiscordRole = PlannerServer & { roleId: string; roleName: string };
export type PlannerMember = { id: string; name: string; username: string; avatar: string };
export type PlannerMembersResponse = ApiResponse & { members: PlannerMember[] };
export type PlannerRolesResponse = ApiResponse & {
    roles: PlannerDiscordRole[];
    allowed: string[];
    botReady: boolean;
};
export function roleKey(role: PlannerDiscordRole): string {
    return `${role.serverId}:${role.roleId}`;
}
export type PlannerChannel = PlannerServer & {
    channelId: string;
    channelName: string;
};
export type PlannerChannelsResponse = ApiResponse & {
    channels: PlannerChannel[];
    allowed: string[];
    botReady: boolean;
};

export function channelKey(channel: PlannerChannel): string {
    return `${channel.serverId}:${channel.channelId}`;
}

export const attendanceStatuses = ["absent", "attended", "benched", "none"] as const;
export type AttendanceStatus = (typeof attendanceStatuses)[number];

export type CharacterRoles = [RaidRole, ...RaidRole[]];
export const ROLE_ORDER: readonly RaidRole[] = ["tank", "heal", "dps"];

export type RaidCharacter = {
    id: string;
    name: string;
    classId: ClassId;
    /** The first role is required and is the main role. Remaining roles are optional offspecs. */
    roles: CharacterRoles;
    main: boolean;
};

export type RaidPlayer = { id: number; revision: number; discordId: string | null; characters: RaidCharacter[] };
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
    roles: CharacterRoles;
    mainName: string | null;
    role: RaidRole;
};

// Reserve all eight groups even when fewer are visible. Slot positions are unsigned TINYINTs.
export const benchStart = MAX_GROUPS * GROUP_SIZE;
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
    time: string;
    discordChannel: string | null;
    discordPostId: string | null;
    discordPostRevision: number | null;
    groupCount: number;
    locked: boolean;
    slots: RaidSlot[];
};
export type DiscordPostAction = "create" | "update" | "delete";
export type PlannerData = ApiResponse & {
    revision: number;
    defaultSetupTime: string;
    players: RaidPlayer[];
    days: string[];
    attendance: AttendanceEntry[];
    setups: RaidSetup[];
};
export type PlannerChanges = {
    defaultSetupTime?: string;
    channelsChanged?: boolean;
    rolesChanged?: boolean;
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

type ExistingRecord = { id: number; revision: number };
type SavedRecord = ExistingRecord | { id: null; revision: 0 };
type DiscordSelection = { allowed: string[]; previous: string };
export type SetupInput = Pick<RaidSetup, "title" | "day" | "time" | "groupCount" | "discordChannel"> & {
    createAttendanceDay: boolean;
    slots: Pick<RaidSlot, "position" | "characterId" | "role">[];
};

export type PlannerRequests = {
    "/roster/save": SavedRecord & { characters: RaidCharacter[]; discordId?: string | null };
    "/roster/delete": ExistingRecord;
    "/day/add": { days: string[] } | { day: string };
    "/day/delete": { day: string };
    "/attendance/save": Omit<AttendanceEntry, "characterName">;
    "/setup/save": SavedRecord & SetupInput;
    "/setup/slots": { id: number; edits: SlotEdit[] };
    "/setup/groups": { id: number; previousGroupCount: number; groupCount: number; removed: SetupInput["slots"] };
    "/setup/post": ExistingRecord & { action: DiscordPostAction };
    "/setup/delete": ExistingRecord;
    "/setup/attend": ExistingRecord;
    "/setup/unlock": ExistingRecord;
    "/default-time": { time: string; previous: string };
    "/channels": DiscordSelection;
    "/roles": DiscordSelection;
};
