import { randomUUID } from "crypto";
import type { PoolConnection, ResultSetHeader } from "mysql2/promise";
import { normalizeCharacterName, type RaidCharacter, type RaidPlayer, type CharacterSpecs } from "@/shared/planner";
import { PlannerError, rows } from "./common";

type CharacterRow = Omit<RaidCharacter, "main" | "specs"> & { playerId: number; isMain: number; specs: string };

export function specsFromSql(specs: string): CharacterSpecs {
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

export async function saveRaidPlayer(
    conn: PoolConnection,
    id: number | null,
    revision: number,
    characters: RaidCharacter[],
    link?: string | null
): Promise<{ playerId: number; previous?: RaidPlayer }> {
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
    const previous = roster.find((player) => player.id === id);
    const discordId = link === undefined ? (previous?.discordId ?? null) : link;
    if (id === null) {
        const [result] = await conn.execute<ResultSetHeader>(
            "INSERT INTO planner_players (revision, discord_id) VALUES (1, ?)",
            [discordId]
        );
        playerId = result.insertId;
    } else {
        if (!previous || previous.revision !== revision)
            throw new PlannerError("The roster player changed. Reload and try again.");
        playerId = id;
        await conn.execute("UPDATE planner_players SET revision = revision + 1, discord_id = ? WHERE id = ?", [
            discordId,
            id,
        ]);
    }

    const oldCharacters = previous?.characters ?? [];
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
    return { playerId, previous };
}

export async function deleteRaidPlayer(conn: PoolConnection, id: number, revision: number): Promise<void> {
    const [result] = await conn.execute<ResultSetHeader>("DELETE FROM planner_players WHERE id = ? AND revision = ?", [
        id,
        revision,
    ]);
    if (!result.affectedRows) throw new PlannerError("The roster player changed. Reload and try again.");
}
