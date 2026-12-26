import type { PoolConnection, RowDataPacket } from "mysql2/promise";
import { CharacterRole, characterSpecs, type CharacterSpec } from "@/shared/wow";

export const setupLogTable = `CREATE TABLE IF NOT EXISTS planner_setup_log (
    id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    setup_id INT UNSIGNED NOT NULL,
    timestamp BIGINT UNSIGNED NOT NULL,
    login_id VARCHAR(20) NOT NULL,
    user_name VARCHAR(32) NOT NULL,
    event JSON NOT NULL,
    INDEX (setup_id, id),
    FOREIGN KEY (setup_id) REFERENCES planner_setups(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`;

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

// Version 7 only stored roles. Use definition order when more than one spec fits.
function legacySpecs(table: string, classId: number, roles: string): CharacterSpec[] {
    return roles.split(",").map((role) => {
        const match = characterSpecs.find((spec) => spec.class === classId && matchesLegacyRole(spec.role, role));
        if (!match) throw new Error(`Cannot migrate ${table}: class_id=${classId}, roles=${roles}.`);
        return match;
    });
}

export async function migratePlannerSpecs(conn: PoolConnection): Promise<void> {
    // Preflight both tables before writing. MySQL commits DDL, so a retry may find either table complete.
    const [characters] = await conn.query<RowDataPacket[]>("SHOW COLUMNS FROM planner_characters");
    const [slots] = await conn.query<RowDataPacket[]>("SHOW COLUMNS FROM planner_slots");
    const characterColumns = new Set(characters.map((column) => column.Field));
    const slotColumns = new Set(slots.map((column) => column.Field));

    const characterUpdates: [string, number, string][] = [];
    if (characterColumns.has("roles")) {
        const [rows] = await conn.query<RowDataPacket[]>("SELECT DISTINCT class_id, roles FROM planner_characters");
        for (const { class_id, roles } of rows) {
            const specs = legacySpecs("planner_characters", class_id, roles);
            characterUpdates.push([specs.map((spec) => spec.specId).join(","), class_id, roles]);
        }
    }

    const slotUpdates: [number, number, string, string][] = [];
    if (slotColumns.has("roles")) {
        const [rows] = await conn.query<RowDataPacket[]>("SELECT DISTINCT class_id, roles, role FROM planner_slots");
        for (const { class_id, roles, role } of rows) {
            // Use the saved slot snapshot, even if the player has since left the roster.
            const specs = legacySpecs("planner_slots", class_id, roles);
            const specId = specs.find((spec) => matchesLegacyRole(spec.role, role))?.specId;
            if (specId === undefined)
                throw new Error(`Cannot migrate planner_slots: class_id=${class_id}, roles=${roles}, role=${role}.`);
            slotUpdates.push([specId, class_id, roles, role]);
        }
    }

    if (characterColumns.has("roles")) {
        if (!characterColumns.has("specs"))
            await conn.query("ALTER TABLE planner_characters ADD COLUMN specs VARCHAR(32) NULL");
        for (const values of characterUpdates) {
            await conn.query("UPDATE planner_characters SET specs = ? WHERE class_id = ? AND roles = ?", values);
        }
        await conn.query("ALTER TABLE planner_characters MODIFY COLUMN specs VARCHAR(32) NOT NULL, DROP COLUMN roles");
    }

    if (slotColumns.has("roles")) {
        if (!slotColumns.has("spec_id"))
            await conn.query("ALTER TABLE planner_slots ADD COLUMN spec_id SMALLINT UNSIGNED NULL");
        for (const values of slotUpdates) {
            await conn.query("UPDATE planner_slots SET spec_id = ? WHERE class_id = ? AND roles = ? AND role = ?", values);
        }
        await conn.query(
            "ALTER TABLE planner_slots MODIFY COLUMN spec_id SMALLINT UNSIGNED NOT NULL, DROP COLUMN role, DROP COLUMN roles"
        );
    }
}
