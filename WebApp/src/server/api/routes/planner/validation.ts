import {
    BENCH_START,
    GROUP_SIZE,
    MAX_CHARACTER_NAME_LENGTH,
    MAX_GROUPS,
    MAX_NOTE_LENGTH,
    MAX_SETUP_TITLE_LENGTH,
    MAX_SLOT_POSITION,
    attendanceStatuses,
    isDiscordPair,
    specsById,
} from "@/shared/planner";
import type { RaidCharacter, SetupInput, PlannerRequests, SlotEdit } from "@/shared/planner";
import { PlannerError } from "@/server/database/tableFunctions/planner/common";

export type Body = Record<string, unknown>;

export function isInteger(value: unknown, min: number, max = 0xffffffff): value is number {
    return typeof value === "number" && Number.isInteger(value) && value >= min && value <= max;
}

function isText(value: unknown, max: number): value is string {
    return typeof value === "string" && Array.from(value).length <= max;
}

export function isDay(value: unknown): value is string {
    if (typeof value !== "string" || !/^[1-9]\d{3}-\d{2}-\d{2}$/.test(value)) return false;
    const parsed = new Date(value + "T00:00:00Z");
    return Number.isFinite(parsed.valueOf()) && parsed.toISOString().slice(0, 10) === value;
}

function isAssignment(slot: SlotEdit["before"]): boolean {
    return isCharacterId(slot?.characterId) && specsById.has(slot.specId);
}

function isCharacterId(value: unknown): value is string {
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

export function parseSetup(body: Body): SetupInput {
    const { title, day, time, groupCount, slots, createAttendanceDay, discordChannel } = body;
    if (!isTime(time)) throw new PlannerError("Enter a valid setup time.");
    if (discordChannel !== null && !isDiscordPair(discordChannel)) throw new PlannerError("Invalid Discord channel.");
    if (
        !isText(title, MAX_SETUP_TITLE_LENGTH) ||
        !title.trim() ||
        !isDay(day) ||
        !isInteger(groupCount, 1, MAX_GROUPS) ||
        typeof createAttendanceDay !== "boolean" ||
        !Array.isArray(slots) ||
        slots.length > groupCount * GROUP_SIZE + MAX_SLOT_POSITION + 1 - BENCH_START
    ) {
        throw new PlannerError("Enter a title, a valid date, and between one and eight groups.");
    }
    const positions = new Set<number>();
    for (const slot of slots) {
        if (
            !slot ||
            !isInteger(slot.position, 0, MAX_SLOT_POSITION) ||
            (slot.position >= groupCount * GROUP_SIZE && slot.position < BENCH_START) ||
            !isAssignment(slot) ||
            positions.has(slot.position)
        )
            throw new PlannerError("Invalid raid slots.");
        positions.add(slot.position);
    }
    return { title: title.trim(), day, time, groupCount, slots, createAttendanceDay, discordChannel };
}

export function saveVersion(body: Body): { id: null; revision: 0 } | { id: number; revision: number } {
    if (body.id === null && body.revision === 0) return { id: null, revision: 0 };
    return existingVersion(body);
}

export function existingVersion(body: Body): { id: number; revision: number } {
    if (!isInteger(body.id, 1) || !isInteger(body.revision, 1)) throw new PlannerError("Invalid record or revision.");
    return { id: body.id, revision: body.revision };
}

export function parseGroupChange(body: Body): PlannerRequests["/setup/groups"] {
    const { id, previousGroupCount, groupCount, removed } = body;
    if (
        !isInteger(id, 1) ||
        !isInteger(previousGroupCount, 1, MAX_GROUPS) ||
        !isInteger(groupCount, 1, MAX_GROUPS) ||
        !Array.isArray(removed) ||
        removed.length > Math.max(0, previousGroupCount - groupCount) * GROUP_SIZE ||
        removed.some(
            (slot) =>
                !isInteger(slot?.position, groupCount * GROUP_SIZE, previousGroupCount * GROUP_SIZE - 1) ||
                !isAssignment(slot)
        )
    )
        throw new PlannerError("Invalid raid group change.");
    return { id, previousGroupCount, groupCount, removed };
}

export function parseSlotEdits(body: Body): PlannerRequests["/setup/slots"] {
    const { id, edits } = body;
    const validSlot = (slot: SlotEdit["before"]) => slot === null || isAssignment(slot);
    if (
        !isInteger(id, 1) ||
        !Array.isArray(edits) ||
        !isInteger(edits.length, 1, 2) ||
        edits.some(
            (edit) => !isInteger(edit?.position, 0, MAX_SLOT_POSITION) || !validSlot(edit.before) || !validSlot(edit.after)
        ) ||
        new Set(edits.map((edit) => edit.position)).size !== edits.length
    )
        throw new PlannerError("Invalid raid slot changes.");
    return { id, edits };
}

export function parsePost(body: Body): PlannerRequests["/setup/post"] {
    const { action } = body;
    if (action !== "create" && action !== "update" && action !== "delete")
        throw new PlannerError("Invalid Discord post request.");
    return { ...existingVersion(body), action };
}

export function parseAttendance(body: Body): PlannerRequests["/attendance/save"] {
    const { day, playerId, characterId, note, revision } = body;
    const status = attendanceStatuses.find((value) => value === body.status);
    if (
        !isDay(day) ||
        !isInteger(playerId, 1) ||
        !isInteger(revision, 0, Number.MAX_SAFE_INTEGER) ||
        !status ||
        !isText(note, MAX_NOTE_LENGTH)
    )
        throw new PlannerError("Invalid attendance entry.");
    const entry = { day, playerId, status, note: note.trim(), revision };
    if (status !== "attended") return { ...entry, characterId: null };
    if (!isCharacterId(characterId)) throw new PlannerError("Invalid attendance entry.");
    return { ...entry, characterId };
}

export function parseRoster(body: Body): PlannerRequests["/roster/save"] {
    const { discordId } = body;
    if (
        discordId !== undefined &&
        discordId !== null &&
        (typeof discordId !== "string" || !/^[1-9]\d{0,19}$/.test(discordId))
    )
        throw new PlannerError("Invalid Discord ID.");
    if (!Array.isArray(body.characters) || !body.characters.length) throw new PlannerError("Add at least one character.");
    const characters = body.characters.map(parseCharacter);
    if (characters.filter((character) => character.main).length !== 1)
        throw new PlannerError("Select exactly one main character.");
    return { ...saveVersion(body), characters, discordId };
}

export function parseDiscordSelection(body: Body): PlannerRequests["/channels"] {
    const { allowed, previous } = body;
    if (typeof previous !== "string" || !Array.isArray(allowed) || !allowed.every(isDiscordPair))
        throw new PlannerError("Invalid Discord selection.");
    return { allowed: [...new Set(allowed)], previous };
}
