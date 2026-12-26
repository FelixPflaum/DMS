import type { PoolConnection } from "mysql2/promise";
import type { SetupEvent, SetupLogPage, SetupLogEntry } from "@/shared/plannerSetupLog";
import { rows } from "./common";

export async function logSetupChanges(
    conn: PoolConnection,
    setupId: number,
    user: { loginId: string; userName: string },
    events: SetupEvent[]
): Promise<void> {
    if (!events.length) return;
    const timestamp = Date.now();
    const values = events.map((event) => [setupId, timestamp, user.loginId, user.userName, JSON.stringify(event)]);
    await conn.query("INSERT INTO planner_setup_log (setup_id, timestamp, login_id, user_name, event) VALUES ?", [values]);
}

export async function getSetupLog(conn: PoolConnection, setupId: number, before?: number): Promise<SetupLogPage> {
    const entries = await rows<Omit<SetupLogEntry, "event"> & { event: string }>(
        conn,
        `SELECT id, timestamp, user_name AS userName, CAST(event AS CHAR CHARACTER SET utf8mb4) AS event
         FROM planner_setup_log WHERE setup_id = ? ${before ? "AND id < ?" : ""}
         ORDER BY id DESC LIMIT 101`,
        before ? [setupId, before] : [setupId]
    );
    return {
        entries: entries.slice(0, 100).map((row) => ({ ...row, event: JSON.parse(row.event) })),
        hasMore: entries.length > 100,
    };
}
