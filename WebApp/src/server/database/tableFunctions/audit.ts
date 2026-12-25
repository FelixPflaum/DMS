import type { PoolConnection } from "mysql2/promise";
import type { DbRowsResult } from "../database";
import { queryInsert, querySelect } from "../database";
import type { AuditRow } from "../types";

/**
 * Add new entry to audit log.
 * @param loginId
 * @param userName
 * @param event
 * @param info
 * @param conn Use the caller's transaction when supplied.
 */
export const addAuditEntry = async (
    loginId: string,
    userName: string,
    event: string,
    info: string,
    conn?: PoolConnection
): Promise<boolean> => {
    return (
        (await queryInsert(
            "audit",
            {
                timestamp: Date.now(),
                loginId: loginId,
                userName: userName,
                event: event,
                info: info,
            },
            conn
        )) != 0
    );
};

/**
 * Add audit log entry with user <SYSTEM>.
 * @param event
 * @param info
 * @returns
 */
export const addSystemAuditEntry = (event: string, info: string): Promise<boolean> => {
    return addAuditEntry("0", "<SYSTEM>", event, info);
};

/**
 * Get audit entries.
 * @param limit How many entries to get.
 * @param pageOffset Pagination page offset.
 * @returns
 */
export const getAuditPage = (limit = 50, pageOffset = 0): Promise<DbRowsResult<AuditRow>> => {
    return querySelect<AuditRow>(`SELECT * FROM audit ORDER BY id DESC LIMIT ? OFFSET ?;`, [limit, pageOffset * limit]);
};
