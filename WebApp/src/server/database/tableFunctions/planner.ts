import { randomUUID } from "crypto";
import { benchStart, DEFAULT_SETUP_TIME, GROUP_SIZE, normalizeCharacterName } from "@/shared/planner";
import type { PoolConnection, ResultSetHeader, RowDataPacket } from "mysql2/promise";
import type {
    AttendanceEntry,
    PlannerData,
    RaidCharacter,
    RaidPlayer,
    CharacterSpecs,
    SetupInput,
    RaidSetup,
    RaidSlot,
    SlotEdit,
} from "@/shared/planner";

type CharacterRow = Omit<RaidCharacter, "main" | "specs"> & { playerId: number; isMain: number; specs: string };
type SlotRow = Omit<RaidSlot, "specs"> & { setupId: number; specs: string };
type SetupRow = Omit<RaidSetup, "slots" | "locked"> & { locked: number };

export class PlannerError extends Error {}

async function rows<T>(conn: PoolConnection, sql: string, values: (string | number)[] = []): Promise<T[]> {
    const [result] = await conn.execute<(RowDataPacket & T)[]>(sql, values);
    return result;
}

function specsFromSql(specs: string): CharacterSpecs {
    return specs.split(",").map(Number) as CharacterSpecs;
}

export async function getPlayers(conn: PoolConnection, id?: number): Promise<RaidPlayer[]> {
    const params = id === undefined ? [] : [id];
    const players = await rows<Omit<RaidPlayer, "characters">>(
        conn,
        "SELECT id, revision, discord_id AS discordId FROM planner_players" + (id === undefined ? "" : " WHERE id = ?"),
        params
    );
    const characters = await rows<CharacterRow>(
        conn,
        `SELECT id, player_id AS playerId, name, class_id AS classId,
        specs, is_main AS isMain FROM planner_characters ${id === undefined ? "" : "WHERE player_id = ?"} ORDER BY is_main DESC, name`,
        params
    );
    const roster = new Map(players.map((player) => [player.id, { ...player, characters: [] as RaidCharacter[] }]));
    for (const { playerId, isMain, specs, ...character } of characters) {
        roster.get(playerId)?.characters.push({ ...character, main: Boolean(isMain), specs: specsFromSql(specs) });
    }
    return [...roster.values()];
}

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
        character_id AS characterId, name, class_id AS classId, specs, main_name AS mainName, spec_id AS specId
        FROM planner_slots ${slotFilter} ORDER BY position`,
        params
    );
    const result = new Map(
        setups.map((setup) => [setup.id, { ...setup, locked: Boolean(setup.locked), slots: [] as RaidSlot[] }])
    );
    for (const { setupId, specs, ...slot } of slots) {
        result.get(setupId)?.slots.push({ ...slot, specs: specsFromSql(specs) });
    }
    return [...result.values()];
}

export async function getRevision(conn: PoolConnection): Promise<number> {
    const [row] = await rows<{ revision: number }>(conn, "SELECT revision FROM planner_write_lock WHERE id = 1");
    return row.revision;
}

export async function getAttendance(conn: PoolConnection, day?: string, playerId?: number): Promise<AttendanceEntry[]> {
    const filter = day === undefined ? "" : playerId === undefined ? "WHERE day = ?" : "WHERE day = ? AND player_id = ?";
    const params = day === undefined ? [] : playerId === undefined ? [day] : [day, playerId];
    return rows<AttendanceEntry>(
        conn,
        `SELECT revision, DATE_FORMAT(day, '%Y-%m-%d') AS day,
        player_id AS playerId, status, character_id AS characterId, character_name AS characterName, note
        FROM planner_attendance ${filter}`,
        params
    );
}

export const setupTimeSetting = "planner_time";

export async function getDefaultSetupTime(conn: PoolConnection): Promise<string> {
    const [setting] = await rows<{ svalue: string }>(conn, "SELECT svalue FROM settings WHERE skey = ?", [setupTimeSetting]);
    return setting?.svalue ?? DEFAULT_SETUP_TIME;
}

export async function getPlannerData(conn: PoolConnection): Promise<PlannerData> {
    const revision = await getRevision(conn);
    const players = await getPlayers(conn);
    const days = await rows<{ day: string }>(
        conn,
        "SELECT DATE_FORMAT(day, '%Y-%m-%d') AS day FROM planner_days ORDER BY day DESC"
    );
    const attendance = await getAttendance(conn);
    const setups = await getSetups(conn);
    const defaultSetupTime = await getDefaultSetupTime(conn);
    return { revision, players, days: days.map(({ day }) => day), attendance, setups, defaultSetupTime };
}

export async function saveRaidPlayer(
    conn: PoolConnection,
    id: number | null,
    revision: number,
    characters: RaidCharacter[],
    discordId: string | null = null
): Promise<number> {
    // The planner write lock covers both this roster read and the subsequent save.
    const roster = await getPlayers(conn);
    const names = new Set<string>();
    for (const player of roster) {
        if (player.id === id) continue;
        for (const character of player.characters) names.add(normalizeCharacterName(character.name));
    }
    for (const character of characters) {
        const name = normalizeCharacterName(character.name);
        if (names.has(name)) throw new PlannerError(`Character name "${character.name}" is already in the roster.`);
        names.add(name);
    }

    let playerId: number;
    let oldCharacters: RaidCharacter[] = [];
    if (id === null) {
        const [result] = await conn.execute<ResultSetHeader>(
            "INSERT INTO planner_players (revision, discord_id) VALUES (1, ?)",
            [discordId]
        );
        playerId = result.insertId;
    } else {
        const current = roster.find((player) => player.id === id);
        if (!current || current.revision !== revision)
            throw new PlannerError("The roster player changed. Reload and try again.");
        oldCharacters = current.characters;
        playerId = id;
        await conn.execute("UPDATE planner_players SET revision = revision + 1, discord_id = ? WHERE id = ?", [
            discordId,
            id,
        ]);
    }

    const knownIds = new Set(oldCharacters.map((character) => character.id));
    const retainedIds = characters.filter((character) => character.id).map((character) => character.id);
    if (new Set(retainedIds).size !== retainedIds.length || retainedIds.some((charId) => !knownIds.has(charId))) {
        throw new PlannerError("Invalid character selection.");
    }
    for (const oldCharacter of oldCharacters) {
        if (!retainedIds.includes(oldCharacter.id)) {
            await conn.execute("DELETE FROM planner_characters WHERE id = ?", [oldCharacter.id]);
        }
    }
    for (const character of characters) {
        const values = [character.name, character.classId, character.specs.join(","), Number(character.main)];
        if (character.id) {
            await conn.execute("UPDATE planner_characters SET name = ?, class_id = ?, specs = ?, is_main = ? WHERE id = ?", [
                ...values,
                character.id,
            ]);
        } else {
            await conn.execute(
                "INSERT INTO planner_characters (name, class_id, specs, is_main, id, player_id) VALUES (?, ?, ?, ?, ?, ?)",
                [...values, randomUUID(), playerId]
            );
        }
    }
    return playerId;
}

export async function deleteRaidPlayer(conn: PoolConnection, id: number, revision: number): Promise<void> {
    const [result] = await conn.execute<ResultSetHeader>("DELETE FROM planner_players WHERE id = ? AND revision = ?", [
        id,
        revision,
    ]);
    if (!result.affectedRows) throw new PlannerError("The roster player changed. Reload and try again.");
}

export async function addAttendanceDays(conn: PoolConnection, days: string[]): Promise<string[]> {
    // The planner write lock keeps this comparison and the insert atomic.
    const [existing] = await conn.query<RowDataPacket[]>(
        "SELECT DATE_FORMAT(day, '%Y-%m-%d') AS day FROM planner_days WHERE day IN (?)",
        [days]
    );
    const known = new Set(existing.map((row) => row.day));
    const added = [...new Set(days)].filter((day) => !known.has(day));
    if (added.length) await conn.query("INSERT INTO planner_days (day) VALUES ?", [added.map((day) => [day])]);
    return added;
}

export async function deleteAttendanceDay(conn: PoolConnection, day: string): Promise<boolean> {
    const [result] = await conn.execute<ResultSetHeader>("DELETE FROM planner_days WHERE day = ?", [day]);
    return result.affectedRows > 0;
}

export async function saveAttendance(
    conn: PoolConnection,
    entry: Omit<AttendanceEntry, "characterName">,
    nextRevision: number
): Promise<{ previous?: AttendanceEntry; playerName: string }> {
    const { day, playerId, status, note, characterId } = entry;
    const [attendanceDay] = await rows<{ day: string }>(conn, "SELECT day FROM planner_days WHERE day = ?", [day]);
    if (!attendanceDay) throw new PlannerError("That attendance day was deleted.");
    const [player] = await rows<{ name: string }>(
        conn,
        "SELECT name FROM planner_characters WHERE player_id = ? AND is_main = 1",
        [playerId]
    );
    if (!player) throw new PlannerError("That roster player was deleted.");
    const [current] = await getAttendance(conn, day, playerId);
    if ((current?.revision ?? 0) !== entry.revision)
        throw new PlannerError("This attendance entry changed. Reopen it to see the latest version.");

    const before = { previous: current, playerName: player.name };
    if (status === "none" && !note) {
        await conn.execute("DELETE FROM planner_attendance WHERE day = ? AND player_id = ?", [day, playerId]);
        return before;
    }
    let name: string | null = null;
    if (status === "attended") {
        if (current?.status === "attended" && current.characterId === characterId && current.characterName) {
            name = current.characterName;
        } else {
            const [character] = await rows<{ name: string }>(
                conn,
                "SELECT name FROM planner_characters WHERE id = ? AND player_id = ?",
                [characterId ?? "", playerId]
            );
            if (!character) throw new PlannerError("Select a character belonging to that player.");
            name = character.name;
        }
    }
    await conn.execute(
        `INSERT INTO planner_attendance (day, player_id, status, character_id, character_name, note, revision)
        VALUES (?, ?, ?, ?, ?, ?, ?) ON DUPLICATE KEY UPDATE status = ?, character_id = ?, character_name = ?, note = ?, revision = ?`,
        [day, playerId, status, characterId, name, note, nextRevision, status, characterId, name, note, nextRevision]
    );
    return before;
}

async function requireSetup(conn: PoolConnection, id: number, revision: number, locked = false): Promise<RaidSetup> {
    const [setup] = await getSetups(conn, id);
    if (!setup || setup.revision !== revision) throw new PlannerError("The setup changed. Reload and try again.");
    if (setup.locked !== locked) throw new PlannerError(locked ? "The setup is already unlocked." : "The setup is locked.");
    return setup;
}

export async function editSetupGroups(
    conn: PoolConnection,
    id: number,
    previousGroupCount: number,
    groupCount: number,
    removed: SetupInput["slots"]
): Promise<RaidSetup> {
    const [setup] = await getSetups(conn, id);
    if (!setup || setup.locked) throw new PlannerError("The setup was locked or deleted.");
    const limit = groupCount * GROUP_SIZE;
    const affected = setup.slots.filter((slot) => slot.position >= limit && slot.position < benchStart);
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
            benchStart,
        ]);
    return {
        ...setup,
        revision: setup.revision + 1,
        groupCount,
        slots: setup.slots.filter(({ position }) => position < limit || position >= benchStart),
    };
}

// The planner transaction serializes writes. Compare only the slots the editor actually touched.
export async function editSetupSlots(conn: PoolConnection, id: number, edits: SlotEdit[]): Promise<void> {
    const [setup] = await getSetups(conn, id);
    if (!setup || setup.locked) throw new PlannerError("The setup was locked or deleted.");
    const slots: SetupInput["slots"] = setup.slots.filter((slot) => !edits.some((edit) => edit.position === slot.position));
    for (const { position, before, after } of edits) {
        const current = setup.slots.find((slot) => slot.position === position);
        if (
            (position >= setup.groupCount * GROUP_SIZE && position < benchStart) ||
            current?.characterId !== before?.characterId ||
            current?.specId !== before?.specId
        )
            throw new PlannerError("A selected slot changed. Check the latest setup and try again.");
        if (after) slots.push({ position, characterId: after.characterId, specId: after.specId });
    }
    await persistSetup(conn, setup, { ...setup, slots, createAttendanceDay: false });
}

export async function saveSetup(
    conn: PoolConnection,
    id: number | null,
    revision: number,
    input: SetupInput
): Promise<{ setupId: number; addedDays: string[] }> {
    const old = id === null ? undefined : await requireSetup(conn, id, revision);
    if (old?.discordPostId && input.discordChannel !== old.discordChannel)
        throw new PlannerError("Delete the Discord post before changing the channel.");
    return persistSetup(conn, old, input);
}

async function persistSetup(
    conn: PoolConnection,
    old: RaidSetup | undefined,
    input: SetupInput
): Promise<{ setupId: number; addedDays: string[] }> {
    const previousByCharacter = new Map(old?.slots.map((slot) => [slot.characterId, slot]));
    const needsRoster = input.slots.some(
        ({ characterId, specId }) => previousByCharacter.get(characterId)?.specId !== specId
    );
    const players = needsRoster ? await getPlayers(conn) : [];
    const roster = new Map(
        players.flatMap((player) => player.characters.map((character) => [character.id, { player, character }] as const))
    );
    const seenPlayers = new Set<number>();
    const slots = input.slots.map(({ position, characterId, specId }): RaidSlot => {
        const previous = previousByCharacter.get(characterId);
        let slot: RaidSlot;
        if (previous?.specId === specId) {
            slot = { ...previous, position };
        } else {
            const entry = roster.get(characterId);
            if (!entry || !entry.character.specs.includes(specId))
                throw new PlannerError("A slotted character or spec is no longer available.");
            const { player, character } = entry;
            slot = {
                position,
                characterId,
                specId,
                playerId: player.id,
                name: character.name,
                classId: character.classId,
                specs: character.specs,
                mainName: character.main ? null : player.characters.find((item) => item.main)!.name,
            };
        }
        if (seenPlayers.has(slot.playerId)) throw new PlannerError("A player can occupy only one slot.");
        seenPlayers.add(slot.playerId);
        return slot;
    });

    const { title, day, time, groupCount, discordChannel } = input;
    // A move or spec change replaces the stored slot. Delete all displaced slots before inserting swaps.
    const unchanged = new Set<number>();
    for (const slot of slots) {
        const previous = previousByCharacter.get(slot.characterId);
        if (previous?.position === slot.position && previous.specId === slot.specId) unchanged.add(slot.position);
    }
    let setupId: number;
    if (!old) {
        const [result] = await conn.execute<ResultSetHeader>(
            "INSERT INTO planner_setups (title, day, start_time, group_count, discord_channel) VALUES (?, ?, ?, ?, ?)",
            [title, day, time, groupCount, discordChannel]
        );
        setupId = result.insertId;
    } else {
        setupId = old.id;
        await conn.execute(
            "UPDATE planner_setups SET title = ?, day = ?, start_time = ?, group_count = ?, discord_channel = ?, revision = revision + 1 WHERE id = ?",
            [title, day, time, groupCount, discordChannel, setupId]
        );
        const removed = old.slots.filter((slot) => !unchanged.has(slot.position)).map((slot) => slot.position);
        if (removed.length)
            await conn.query("DELETE FROM planner_slots WHERE setup_id = ? AND position IN (?)", [setupId, removed]);
    }
    const addedDays = input.createAttendanceDay ? await addAttendanceDays(conn, [day]) : [];
    for (const slot of slots) {
        if (unchanged.has(slot.position)) continue;
        await conn.execute(
            `INSERT INTO planner_slots (setup_id, position, player_id, character_id, name, class_id, specs, main_name, spec_id)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [
                setupId,
                slot.position,
                slot.playerId,
                slot.characterId,
                slot.name,
                slot.classId,
                slot.specs.join(","),
                slot.mainName,
                slot.specId,
            ]
        );
    }
    return { setupId, addedDays };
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
): Promise<{ addedDays: string[]; previous: AttendanceEntry[]; playerNames: Map<number, string> }> {
    const setup = await requireSetup(conn, id, revision);
    if (!setup.slots.length) throw new PlannerError("Add at least one character before recording attendance.");
    const players = await getPlayers(conn);
    const playerNames = new Map(
        players.map((player) => [player.id, player.characters.find((character) => character.main)!.name])
    );
    for (const slot of setup.slots) {
        if (!playerNames.has(slot.playerId)) {
            throw new PlannerError(
                `Remove ${slot.name} from the setup before recording attendance. Their roster player was deleted.`
            );
        }
    }
    const addedDays = await addAttendanceDays(conn, [setup.day]);
    const previous = addedDays.length ? [] : await getAttendance(conn, setup.day);
    for (const slot of setup.slots) {
        const bench = slot.position >= benchStart;
        const values = [
            bench ? "benched" : "attended",
            bench ? null : slot.characterId,
            bench ? null : slot.name,
            nextRevision,
        ];
        await conn.execute(
            `INSERT INTO planner_attendance (day, player_id, status, character_id, character_name, note,revision)
            VALUES (?, ?, ?, ?, ?, '',?) ON DUPLICATE KEY UPDATE status = ?, character_id = ?, character_name = ?, revision = ?`,
            [setup.day, slot.playerId, ...values, ...values]
        );
    }
    await setSetupLocked(conn, setup, true);
    return { addedDays, previous, playerNames };
}

export async function unlockSetup(conn: PoolConnection, id: number, revision: number): Promise<void> {
    const setup = await requireSetup(conn, id, revision, true);
    await setSetupLocked(conn, setup, false);
}

async function setSetupLocked(conn: PoolConnection, setup: RaidSetup, locked: boolean): Promise<void> {
    // Lock changes leave the embed unchanged. Only advance a post that was already current.
    const revision = setup.revision + 1;
    const postRevision = setup.discordPostRevision === setup.revision ? revision : setup.discordPostRevision;
    await conn.execute("UPDATE planner_setups SET locked = ?, revision = ?, discord_post_revision = ? WHERE id = ?", [
        Number(locked),
        revision,
        postRevision,
        setup.id,
    ]);
}
