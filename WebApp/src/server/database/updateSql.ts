import type { PoolConnection, RowDataPacket } from "mysql2/promise";
import type { SettingsRow } from "./types";

export const updateDatabase = async (conn: PoolConnection): Promise<number> => {
    const [res] = await conn.query<RowDataPacket[]>("SELECT * FROM settings WHERE skey='database_version'");

    if (res.length == 0) {
        throw new Error("database_version settings entry doesn't exist!");
    }

    const dbVersion = parseInt((res[0] as SettingsRow).svalue);

    return dbVersion;
};
