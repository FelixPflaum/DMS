import type { PoolConnection, RowDataPacket } from "mysql2/promise";
import { CharacterRole } from "@/shared/wow";
import { specRole, specsById } from "@/shared/planner";

export const plannerTables = [
    // A shared row serializes planner writes, including decisions based on the absence of a date or setup.
    `CREATE TABLE IF NOT EXISTS planner_write_lock (
        id TINYINT UNSIGNED PRIMARY KEY,
        revision BIGINT UNSIGNED NOT NULL DEFAULT 1
    ) ENGINE=InnoDB`,
    "INSERT IGNORE INTO planner_write_lock (id) VALUES (1)",
    `CREATE TABLE IF NOT EXISTS planner_players (
        id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
        revision INT UNSIGNED NOT NULL DEFAULT 1,
        discord_id VARCHAR(20) NULL
    ) ENGINE=InnoDB`,
    `CREATE TABLE IF NOT EXISTS planner_characters (
        id CHAR(36) PRIMARY KEY,
        player_id INT UNSIGNED NOT NULL,
        name VARCHAR(25) NOT NULL,
        class_id TINYINT UNSIGNED NOT NULL,
        specs VARCHAR(32) NOT NULL,
        is_main BOOLEAN NOT NULL,
        FOREIGN KEY (player_id) REFERENCES planner_players(id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
    `CREATE TABLE IF NOT EXISTS planner_days (
        day DATE PRIMARY KEY
    ) ENGINE=InnoDB`,
    `CREATE TABLE IF NOT EXISTS planner_attendance (
        day DATE NOT NULL,
        player_id INT UNSIGNED NOT NULL,
        status ENUM('absent', 'attended', 'benched', 'none') NOT NULL,
        character_id CHAR(36),
        character_name VARCHAR(25),
        note TEXT NOT NULL,
        revision BIGINT UNSIGNED NOT NULL DEFAULT 1,
        PRIMARY KEY (day, player_id),
        FOREIGN KEY (day) REFERENCES planner_days(day) ON DELETE CASCADE,
        FOREIGN KEY (player_id) REFERENCES planner_players(id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
    `CREATE TABLE IF NOT EXISTS planner_setups (
        id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
        revision INT UNSIGNED NOT NULL DEFAULT 1,
        title VARCHAR(120) NOT NULL,
        day DATE NOT NULL,
        start_time TIME NOT NULL DEFAULT '00:00:00',
        group_count TINYINT UNSIGNED NOT NULL,
        locked BOOLEAN NOT NULL DEFAULT 0,
        discord_channel VARCHAR(41) NULL,
        discord_post_id VARCHAR(20) NULL,
        discord_post_revision INT UNSIGNED NULL,
        INDEX (day)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
    `CREATE TABLE IF NOT EXISTS planner_slots (
        setup_id INT UNSIGNED NOT NULL,
        position TINYINT UNSIGNED NOT NULL,
        player_id INT UNSIGNED NOT NULL,
        character_id CHAR(36) NOT NULL,
        name VARCHAR(25) NOT NULL,
        class_id TINYINT UNSIGNED NOT NULL,
        specs VARCHAR(32) NOT NULL,
        main_name VARCHAR(25),
        spec_id SMALLINT UNSIGNED NOT NULL,
        PRIMARY KEY (setup_id, position),
        UNIQUE KEY (setup_id, player_id),
        FOREIGN KEY (setup_id) REFERENCES planner_setups(id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
];

function matchesLegacyRole(role: CharacterRole, legacy: string): boolean {
    if (legacy === "tank") return role === CharacterRole.Tank;
    if (legacy === "heal") return role === CharacterRole.Heal;
    return legacy === "dps" && (role === CharacterRole.Range || role === CharacterRole.Melee);
}

export async function migratePlannerSpecs(conn: PoolConnection): Promise<void> {
    // Preflight both tables before changing either. MySQL commits DDL even on a failed upgrade.
    const pending = [];
    for (const table of ["planner_characters", "planner_slots"]) {
        const [columns] = await conn.query<RowDataPacket[]>(`SHOW COLUMNS FROM ${table}`);
        if (!columns.some((column) => column.Field === "roles")) continue;
        const [rows] = await conn.query<RowDataPacket[]>(`SELECT DISTINCT class_id, roles FROM ${table}`);
        const mappings = rows.map(({ class_id, roles }) => {
            // Legacy roles cannot distinguish e.g. Arms from Fury. Use definition order for ties.
            const specs = roles.split(",").map((role: string) => {
                const match = [...specsById.values()].find(
                    (spec) => spec.class === class_id && matchesLegacyRole(spec.role, role)
                );
                if (!match)
                    throw new Error(
                        `Cannot migrate ${table}: correct class_id=${class_id}, roles=${roles} before retrying.`
                    );
                return match.specId;
            });
            return [specs.join(","), class_id, roles];
        });
        pending.push({ table, mappings, hasSpecs: columns.some((column) => column.Field === "specs") });
    }

    for (const { table, mappings, hasSpecs } of pending) {
        if (!hasSpecs) await conn.query(`ALTER TABLE ${table} ADD COLUMN specs VARCHAR(32) NULL`);
        for (const values of mappings) {
            await conn.query(`UPDATE ${table} SET specs = ? WHERE class_id = ? AND roles = ?`, values);
        }
        await conn.query(`ALTER TABLE ${table} MODIFY COLUMN specs VARCHAR(32) NOT NULL, DROP COLUMN roles`);
    }
}

export async function migrateSlotRoles(conn: PoolConnection): Promise<void> {
    const [columns] = await conn.query<RowDataPacket[]>("SHOW COLUMNS FROM planner_slots");
    if (!columns.some((column) => column.Field === "role" && column.Type.startsWith("enum"))) return;

    // A legacy DPS assignment may match both ranged and melee. Prefer the main spec, then offspec order.
    const [rows] = await conn.query<RowDataPacket[]>("SELECT DISTINCT specs, role FROM planner_slots");
    const assignments = rows.map(({ specs, role }) => {
        const assigned = specs
            .split(",")
            .map(Number)
            .map(specRole)
            .find((value: CharacterRole) => matchesLegacyRole(value, role));
        if (assigned === undefined) throw new Error(`Cannot migrate planner_slots: specs=${specs}, role=${role}.`);
        return [assigned, specs, role];
    });

    // Keep the original enum until all values have been converted so interrupted upgrades can retry.
    if (!columns.some((column) => column.Field === "assigned_role"))
        await conn.query("ALTER TABLE planner_slots ADD COLUMN assigned_role TINYINT UNSIGNED NULL");
    for (const values of assignments) {
        await conn.query("UPDATE planner_slots SET assigned_role = ? WHERE specs = ? AND role = ?", values);
    }
    await conn.query(
        "ALTER TABLE planner_slots DROP COLUMN role, CHANGE COLUMN assigned_role role TINYINT UNSIGNED NOT NULL"
    );
}

export async function migrateSlotSpecs(conn: PoolConnection): Promise<void> {
    const [columns] = await conn.query<RowDataPacket[]>("SHOW COLUMNS FROM planner_slots");
    if (!columns.some((column) => column.Field === "role")) return;

    // Match the old display, using the snapshot even if the player has since left the roster.
    const [rows] = await conn.query<(RowDataPacket & { specs: string; role: CharacterRole })[]>(
        "SELECT DISTINCT specs, role FROM planner_slots"
    );
    const assignments = rows.map(({ specs, role }) => {
        const specId = specs
            .split(",")
            .map(Number)
            .find((id) => specRole(id) === role);
        if (specId === undefined) throw new Error(`Cannot migrate planner_slots: specs=${specs}, role=${role}.`);
        return [specId, specs, role];
    });

    if (!columns.some((column) => column.Field === "spec_id"))
        await conn.query("ALTER TABLE planner_slots ADD COLUMN spec_id SMALLINT UNSIGNED NULL");
    for (const values of assignments) {
        await conn.query("UPDATE planner_slots SET spec_id = ? WHERE specs = ? AND role = ?", values);
    }
    await conn.query("ALTER TABLE planner_slots MODIFY COLUMN spec_id SMALLINT UNSIGNED NOT NULL, DROP COLUMN role");
}
