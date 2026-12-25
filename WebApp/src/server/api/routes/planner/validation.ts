import type { CharacterRole } from "@/shared/wow";
import {
    GROUP_SIZE,
    MAX_GROUPS,
    MAX_CHARACTER_NAME_LENGTH,
    MAX_SETUP_TITLE_LENGTH,
    isDiscordPair,
    benchStart,
    maxSlotPosition,
    ROLE_ORDER,
    specsById,
} from "@/shared/planner";
import type { RaidCharacter, SetupInput } from "@/shared/planner";
import { PlannerError } from "@/server/database/tableFunctions/planner";

export function isInteger(value: unknown, min: number, max = 0xffffffff): value is number {
    return typeof value === "number" && Number.isInteger(value) && value >= min && value <= max;
}

export function isText(value: unknown, max: number): value is string {
    return typeof value === "string" && Array.from(value).length <= max;
}

export function isDay(value: unknown): value is string {
    if (typeof value !== "string" || !/^[1-9]\d{3}-\d{2}-\d{2}$/.test(value)) return false;
    const parsed = new Date(value + "T00:00:00Z");
    return Number.isFinite(parsed.valueOf()) && parsed.toISOString().slice(0, 10) === value;
}

export function isRole(value: unknown): value is CharacterRole {
    return ROLE_ORDER.some((role) => role === value);
}

export function isCharacterId(value: unknown): value is string {
    return typeof value === "string" && /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/.test(value);
}

export function parseCharacter(value: unknown): RaidCharacter {
    const char = value as Partial<RaidCharacter> | null;
    if (
        !char ||
        (char.id !== "" && !isCharacterId(char.id)) ||
        !isText(char.name, MAX_CHARACTER_NAME_LENGTH) ||
        !char.name.trim() ||
        !isInteger(char.classId, 1, 13) ||
        typeof char.main !== "boolean" ||
        !Array.isArray(char.specs) ||
        !char.specs.length ||
        char.specs.some((id) => specsById.get(id)?.class !== char.classId) ||
        new Set(char.specs).size !== char.specs.length
    ) {
        throw new PlannerError(
            `Each character needs a name of up to ${MAX_CHARACTER_NAME_LENGTH} characters, a class, and a main spec. All specs must be distinct and belong to that class.`
        );
    }
    return { id: char.id, name: char.name.trim(), classId: char.classId, main: char.main, specs: char.specs };
}

export function isTime(value: unknown): value is string {
    return typeof value === "string" && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value);
}

export function parseSetup(body: Partial<SetupInput>): SetupInput {
    const { title, day, time, groupCount, slots, createAttendanceDay, discordChannel = null } = body;
    if (!isTime(time)) throw new PlannerError("Enter a valid setup time.");
    if (discordChannel !== null && !isDiscordPair(discordChannel)) throw new PlannerError("Invalid Discord channel.");
    if (
        !isText(title, MAX_SETUP_TITLE_LENGTH) ||
        !title.trim() ||
        !isDay(day) ||
        !isInteger(groupCount, 1, MAX_GROUPS) ||
        typeof createAttendanceDay !== "boolean" ||
        !Array.isArray(slots) ||
        slots.length > groupCount * GROUP_SIZE + maxSlotPosition + 1 - benchStart
    ) {
        throw new PlannerError("Enter a title, a valid date, and between one and eight groups.");
    }
    const positions = new Set<number>();
    for (const slot of slots) {
        if (
            !slot ||
            !isInteger(slot.position, 0, maxSlotPosition) ||
            (slot.position >= groupCount * GROUP_SIZE && slot.position < benchStart) ||
            !isCharacterId(slot.characterId) ||
            !isRole(slot.role) ||
            positions.has(slot.position)
        )
            throw new PlannerError("Invalid raid slots.");
        positions.add(slot.position);
    }
    return { title: title.trim(), day, time, groupCount, slots, createAttendanceDay, discordChannel };
}

export type Body = Record<string, unknown>;

export function saveVersion(body: Body): { id: number | null; revision: number } {
    if (body.id === null) return { id: null, revision: 0 };
    return existingVersion(body);
}

export function existingVersion(body: Body): { id: number; revision: number } {
    if (!isInteger(body.id, 1) || !isInteger(body.revision, 1)) throw new PlannerError("Invalid record or revision.");
    return { id: body.id, revision: body.revision };
}
