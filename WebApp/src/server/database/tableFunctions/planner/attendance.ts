import type { PoolConnection, ResultSetHeader, RowDataPacket } from "mysql2/promise";
import type { AttendanceEntry } from "@/shared/planner";
import { PlannerError, rows } from "./common";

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
): Promise<{ previous?: AttendanceEntry; saved?: AttendanceEntry; playerName: string }> {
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
    return { ...before, saved: { ...entry, characterName: name, revision: nextRevision } };
}
