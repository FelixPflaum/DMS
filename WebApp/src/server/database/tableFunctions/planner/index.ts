import type { PoolConnection } from "mysql2/promise";
import { DEFAULT_SETUP_TIME, type PlannerData } from "@/shared/planner";
import { rows } from "./common";
import { getPlayers } from "./roster";
import { getAttendance } from "./attendance";
import { getSetups } from "./setups";

export async function getRevision(conn: PoolConnection): Promise<number> {
    const [row] = await rows<{ revision: number }>(conn, "SELECT revision FROM planner_write_lock WHERE id = 1");
    return row.revision;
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
