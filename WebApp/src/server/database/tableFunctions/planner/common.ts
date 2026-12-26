import type { PoolConnection, RowDataPacket } from "mysql2/promise";

export class PlannerError extends Error {}

export async function rows<T>(conn: PoolConnection, sql: string, values: (string | number)[] = []): Promise<T[]> {
    const [result] = await conn.execute<(RowDataPacket & T)[]>(sql, values);
    return result;
}
