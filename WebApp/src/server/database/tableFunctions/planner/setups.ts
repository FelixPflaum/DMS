import type { PoolConnection, ResultSetHeader } from "mysql2/promise";
import { BENCH_START, GROUP_SIZE } from "@/shared/planner";
import type {
    AttendanceEntry,
    SetupCreation,
    SetupDetails,
    SlotReference,
    RaidSetup,
    RaidSlot,
    SlotEdit,
} from "@/shared/planner";
import { PlannerError, rows } from "./common";
import { specsFromSql } from "./roster";
import { addAttendanceDays, deleteAttendanceDay, getAttendance } from "./attendance";

type SlotRow = RaidSlot & { setupId: number };
type SetupRow = Omit<RaidSetup, "slots" | "locked"> & { locked: number };

export async function getSetupDiscordIds(conn: PoolConnection, setupId: number): Promise<string[]> {
    const players = await rows<{ discordId: string }>(
        conn,
        `SELECT DISTINCT p.discord_id AS discordId FROM planner_slots s
        JOIN planner_players p ON p.id = s.player_id
        WHERE s.setup_id = ? AND p.discord_id IS NOT NULL`,
        [setupId]
    );
    return players.map(({ discordId }) => discordId);
}

export async function getSetups(conn: PoolConnection, id?: number): Promise<RaidSetup[]> {
    const filter = id === undefined ? "" : "WHERE id = ?";
    const slotFilter = id === undefined ? "" : "WHERE setup_id = ?";
    const params = id === undefined ? [] : [id];
    const setups = await rows<SetupRow>(
        conn,
        `SELECT id, revision, title, DATE_FORMAT(day, '%Y-%m-%d') AS day, TIME_FORMAT(start_time, '%H:%i') AS time,
        discord_channel AS discordChannel, discord_post_id AS discordPostId, discord_post_revision AS discordPostRevision,
        group_count AS groupCount, locked FROM planner_setups ${filter} ORDER BY day DESC, start_time DESC, title, id DESC`,
        params
    );
    const slots = await rows<SlotRow>(
        conn,
        `SELECT setup_id AS setupId, position, player_id AS playerId,
        character_id AS characterId, name, class_id AS classId, main_name AS mainName, spec_id AS specId
        FROM planner_slots ${slotFilter} ORDER BY position`,
        params
    );
    const result = new Map(
        setups.map((setup) => [setup.id, { ...setup, locked: Boolean(setup.locked), slots: [] as RaidSlot[] }])
    );
    for (const { setupId, ...slot } of slots) {
        result.get(setupId)?.slots.push(slot);
    }
    return [...result.values()];
}

export async function requireSetup(conn: PoolConnection, id: number, revision: number, locked = false): Promise<RaidSetup> {
    const [setup] = await getSetups(conn, id);
    if (!setup || setup.revision !== revision) throw new PlannerError("The setup changed. Reload and try again.");
    if (setup.locked !== locked) throw new PlannerError(locked ? "The setup is already unlocked." : "The setup is locked.");
    return setup;
}

export async function createSetup(
    conn: PoolConnection,
    { title, day, time, groupCount, discordChannel, createAttendanceDay }: SetupCreation
): Promise<{ setup: RaidSetup; addedDays: string[] }> {
    const [result] = await conn.execute<ResultSetHeader>(
        "INSERT INTO planner_setups (title, day, start_time, group_count, discord_channel) VALUES (?, ?, ?, ?, ?)",
        [title, day, time, groupCount, discordChannel]
    );
    const addedDays = createAttendanceDay ? await addAttendanceDays(conn, [day]) : [];
    const setup: RaidSetup = {
        id: result.insertId,
        revision: 1,
        title,
        day,
        time,
        groupCount,
        discordChannel,
        locked: false,
        discordPostId: null,
        discordPostRevision: null,
        slots: [],
    };
    return { setup, addedDays };
}

export async function updateSetupHeader(
    conn: PoolConnection,
    setup: RaidSetup,
    { title, day, time, discordChannel }: SetupDetails
): Promise<RaidSetup> {
    if (setup.discordPostId && discordChannel !== setup.discordChannel)
        throw new PlannerError("Delete the Discord post before changing the channel.");
    await conn.execute(
        "UPDATE planner_setups SET title = ?, day = ?, start_time = ?, discord_channel = ?, revision = revision + 1 WHERE id = ?",
        [title, day, time, discordChannel, setup.id]
    );
    return { ...setup, title, day, time, discordChannel, revision: setup.revision + 1 };
}

export async function editSetupGroups(
    conn: PoolConnection,
    id: number,
    previousGroupCount: number,
    groupCount: number,
    removed: SlotReference[]
): Promise<{ previous: RaidSetup; setup: RaidSetup }> {
    const [setup] = await getSetups(conn, id);
    if (!setup || setup.locked) throw new PlannerError("The setup was locked or deleted.");
    const limit = groupCount * GROUP_SIZE;
    const affected = setup.slots.filter((slot) => slot.position >= limit && slot.position < BENCH_START);
    if (
        setup.groupCount !== previousGroupCount ||
        affected.length !== removed.length ||
        affected.some(
            (slot) =>
                !removed.some(
                    (item) =>
                        item.position === slot.position &&
                        item.characterId === slot.characterId &&
                        item.specId === slot.specId
                )
        )
    )
        throw new PlannerError("The groups changed. Check the latest setup and try again.");
    await conn.execute("UPDATE planner_setups SET group_count = ?, revision = revision + 1 WHERE id = ?", [groupCount, id]);
    if (affected.length)
        await conn.execute("DELETE FROM planner_slots WHERE setup_id = ? AND position >= ? AND position < ?", [
            id,
            limit,
            BENCH_START,
        ]);
    return {
        previous: setup,
        setup: {
            ...setup,
            revision: setup.revision + 1,
            groupCount,
            slots: setup.slots.filter(({ position }) => position < limit || position >= BENCH_START),
        },
    };
}

export async function fillSetupSlots(
    conn: PoolConnection,
    setup: RaidSetup,
    sourceId: number,
    sourceRevision: number
): Promise<RaidSetup> {
    if (sourceId === setup.id) throw new PlannerError("Select another setup.");
    const [source] = await getSetups(conn, sourceId);
    if (!source || source.revision !== sourceRevision)
        throw new PlannerError("The selected setup changed. Check the latest setup and try again.");
    if (!source.slots.length) throw new PlannerError("The selected setup is empty.");

    let groupCount = setup.groupCount;
    for (const { position } of source.slots) {
        if (position < BENCH_START) groupCount = Math.max(groupCount, Math.floor(position / GROUP_SIZE) + 1);
    }

    await conn.execute("DELETE FROM planner_slots WHERE setup_id = ?", [setup.id]);
    await conn.execute(
        `INSERT INTO planner_slots (setup_id, position, player_id, character_id, name, class_id, main_name, spec_id)
        SELECT ?, position, player_id, character_id, name, class_id, main_name, spec_id
        FROM planner_slots WHERE setup_id = ?`,
        [setup.id, sourceId]
    );
    await conn.execute("UPDATE planner_setups SET group_count = ?, revision = revision + 1 WHERE id = ?", [
        groupCount,
        setup.id,
    ]);
    return { ...setup, revision: setup.revision + 1, groupCount, slots: source.slots };
}

async function resolveSlot(
    conn: PoolConnection,
    slots: RaidSlot[],
    { position, characterId, specId }: SlotReference
): Promise<RaidSlot> {
    // Moving a saved assignment must still work after a roster rename or deletion.
    const snapshot = slots.find((slot) => slot.characterId === characterId && slot.specId === specId);
    if (snapshot) return { ...snapshot, position };

    const [character] = await rows<Pick<RaidSlot, "playerId" | "name" | "classId" | "mainName"> & { specs: string }>(
        conn,
        `SELECT c.player_id AS playerId, c.name, c.class_id AS classId, c.specs, IF(c.is_main, NULL, m.name) AS mainName
        FROM planner_characters c JOIN planner_characters m ON m.player_id = c.player_id AND m.is_main = 1
        WHERE c.id = ?`,
        [characterId]
    );
    if (!character || !specsFromSql(character.specs).includes(specId))
        throw new PlannerError("A slotted character or spec is no longer available.");
    const { playerId, name, classId, mainName } = character;
    return { position, characterId, specId, playerId, name, classId, mainName };
}

// Compare only touched positions so unrelated edits made by other users survive.
export async function editSetupSlots(
    conn: PoolConnection,
    id: number,
    edits: SlotEdit[]
): Promise<{ previous: RaidSetup; setup: RaidSetup }> {
    const [setup] = await getSetups(conn, id);
    if (!setup || setup.locked) throw new PlannerError("The setup was locked or deleted.");
    const slots = new Map(setup.slots.map((slot) => [slot.position, slot]));
    const removed: number[] = [];
    for (const { position, before } of edits) {
        const current = slots.get(position);
        if (
            (position >= setup.groupCount * GROUP_SIZE && position < BENCH_START) ||
            current?.characterId !== before?.characterId ||
            current?.specId !== before?.specId
        )
            throw new PlannerError("A selected slot changed. Check the latest setup and try again.");
        if (slots.delete(position)) removed.push(position);
    }

    const players = new Set(Array.from(slots.values(), (slot) => slot.playerId));
    const replacements: RaidSlot[] = [];
    for (const { position, after } of edits) {
        if (!after) continue;
        const slot = await resolveSlot(conn, setup.slots, { ...after, position });
        if (players.has(slot.playerId)) throw new PlannerError("A player can occupy only one slot.");
        players.add(slot.playerId);
        replacements.push(slot);
    }

    // Clear both sides of a swap before inserting either player.
    if (removed.length) await conn.query("DELETE FROM planner_slots WHERE setup_id = ? AND position IN (?)", [id, removed]);
    for (const slot of replacements) {
        await conn.execute(
            `INSERT INTO planner_slots (setup_id, position, player_id, character_id, name, class_id, main_name, spec_id)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
            [id, slot.position, slot.playerId, slot.characterId, slot.name, slot.classId, slot.mainName, slot.specId]
        );
    }
    await conn.execute("UPDATE planner_setups SET revision = revision + 1 WHERE id = ?", [id]);
    return {
        previous: setup,
        setup: {
            ...setup,
            revision: setup.revision + 1,
            slots: [...slots.values(), ...replacements].sort((a, b) => a.position - b.position),
        },
    };
}

export async function saveDiscordPost(
    conn: PoolConnection,
    setup: RaidSetup,
    { discordChannel, discordPostId }: Pick<RaidSetup, "discordChannel" | "discordPostId">
): Promise<RaidSetup> {
    const revision = setup.revision + 1;
    const discordPostRevision = discordPostId === null ? null : revision;
    const [result] = await conn.execute<ResultSetHeader>(
        "UPDATE planner_setups SET discord_channel = ?, discord_post_id = ?, discord_post_revision = ?, revision = ? WHERE id = ? AND revision = ?",
        [discordChannel, discordPostId, discordPostRevision, revision, setup.id, setup.revision]
    );
    if (!result.affectedRows)
        throw new PlannerError("The setup changed while saving the Discord post. Reload to check its status.");
    return { ...setup, discordChannel, discordPostId, discordPostRevision, revision };
}

export async function deleteSetup(
    conn: PoolConnection,
    id: number,
    revision: number
): Promise<{ notice?: string; deletedDay?: string }> {
    const { day, discordPostId } = await requireSetup(conn, id, revision);
    if (discordPostId) throw new PlannerError("Delete the Discord post before deleting the setup.");
    await conn.execute("DELETE FROM planner_setups WHERE id = ?", [id]);
    const [attendanceDay] = await rows<{ day: string }>(conn, "SELECT day FROM planner_days WHERE day = ?", [day]);
    if (!attendanceDay) return {};
    const [other] = await rows<{ id: number }>(conn, "SELECT id FROM planner_setups WHERE day = ? LIMIT 1", [day]);
    const [recorded] = await rows<{ playerId: number }>(
        conn,
        "SELECT player_id AS playerId FROM planner_attendance WHERE day = ? LIMIT 1",
        [day]
    );
    if (other && recorded) return { notice: "Attendance day kept because it has another setup and recorded attendance." };
    if (other) return { notice: "Attendance day kept because another setup uses it." };
    if (recorded) return { notice: "Attendance day kept because it has recorded attendance." };
    await deleteAttendanceDay(conn, day);
    return { deletedDay: day, notice: "The empty attendance day was also deleted." };
}

export async function recordSetupAttendance(
    conn: PoolConnection,
    id: number,
    revision: number,
    nextRevision: number
): Promise<{
    setup: RaidSetup;
    addedDays: string[];
    attendance: AttendanceEntry[];
    previous: Map<number, AttendanceEntry>;
    playerNames: Map<number, string>;
}> {
    const setup = await requireSetup(conn, id, revision);
    if (!setup.slots.length) throw new PlannerError("Add at least one character before recording attendance.");
    const mains = await rows<{ playerId: number; name: string }>(
        conn,
        `SELECT c.player_id AS playerId, c.name FROM planner_characters c
        JOIN planner_slots s ON s.player_id = c.player_id WHERE s.setup_id = ? AND c.is_main = 1`,
        [id]
    );
    const playerNames = new Map(mains.map(({ playerId, name }) => [playerId, name]));
    for (const slot of setup.slots) {
        if (!playerNames.has(slot.playerId)) {
            throw new PlannerError(
                `Remove ${slot.name} from the setup before recording attendance. Their roster player was deleted.`
            );
        }
    }
    const addedDays = await addAttendanceDays(conn, [setup.day]);
    const existing = addedDays.length ? [] : await getAttendance(conn, setup.day);
    const previous = new Map(existing.map((entry) => [entry.playerId, entry]));
    const attendance: AttendanceEntry[] = [];
    for (const slot of setup.slots) {
        const bench = slot.position >= BENCH_START;
        const entry: AttendanceEntry = {
            day: setup.day,
            playerId: slot.playerId,
            status: bench ? "benched" : "attended",
            characterId: bench ? null : slot.characterId,
            characterName: bench ? null : slot.name,
            note: previous.get(slot.playerId)?.note ?? "",
            revision: nextRevision,
        };
        attendance.push(entry);
        const values = [entry.status, entry.characterId, entry.characterName, nextRevision];
        await conn.execute(
            `INSERT INTO planner_attendance (day, player_id, status, character_id, character_name, note, revision)
            VALUES (?, ?, ?, ?, ?, '', ?) ON DUPLICATE KEY UPDATE status = ?, character_id = ?, character_name = ?, revision = ?`,
            [setup.day, slot.playerId, ...values, ...values]
        );
    }
    const locked = await setSetupLocked(conn, setup, true);
    return { setup: locked, addedDays, attendance, previous, playerNames };
}

export async function unlockSetup(conn: PoolConnection, id: number, revision: number): Promise<RaidSetup> {
    const setup = await requireSetup(conn, id, revision, true);
    return setSetupLocked(conn, setup, false);
}

async function setSetupLocked(conn: PoolConnection, setup: RaidSetup, locked: boolean): Promise<RaidSetup> {
    // Lock changes leave the embed unchanged. Only advance a post that was already current.
    const revision = setup.revision + 1;
    const postRevision = setup.discordPostRevision === setup.revision ? revision : setup.discordPostRevision;
    await conn.execute("UPDATE planner_setups SET locked = ?, revision = ?, discord_post_revision = ? WHERE id = ?", [
        Number(locked),
        revision,
        postRevision,
        setup.id,
    ]);
    return { ...setup, locked, revision, discordPostRevision: postRevision };
}
