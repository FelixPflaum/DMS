import type { PoolConnection, RowDataPacket } from "mysql2/promise";
import type { SettingsRow } from "./types";
import { migratePlannerSpecs, migrateSlotRoles, migrateSlotSpecs, plannerTables } from "./plannerSchema";

export const updateDatabase = async (
    conn: PoolConnection
): Promise<{ wasUpdated: boolean; oldVersion: number; newVersion: number; refreshProfessionData: boolean }> => {
    const [res] = await conn.query<RowDataPacket[]>("SELECT * FROM settings WHERE skey='database_version'");

    if (res.length == 0) {
        throw new Error("database_version settings entry doesn't exist!");
    }

    const dbVersion = parseInt((res[0] as SettingsRow).svalue);
    let newDbVersion = dbVersion;

    if (dbVersion < 2) {
        // DDL is auto-committed in MySQL, so allow retrying a partially applied update.
        await conn.query(`CREATE TABLE IF NOT EXISTS user_professions (
            id INT UNSIGNED NOT NULL AUTO_INCREMENT,
            user_id VARCHAR(20) NOT NULL,
            character_name VARCHAR(30) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
            skill_line_id INT UNSIGNED NOT NULL,
            skill_level INT UNSIGNED NOT NULL,
            PRIMARY KEY (id),
            UNIQUE KEY (user_id, character_name, skill_line_id),
            FOREIGN KEY (user_id) REFERENCES users(loginId) ON DELETE CASCADE ON UPDATE CASCADE
        )`);
        await conn.query(`CREATE TABLE IF NOT EXISTS user_profession_recipes (
            user_profession_id INT UNSIGNED NOT NULL,
            recipe_spell_id INT UNSIGNED NOT NULL,
            PRIMARY KEY (user_profession_id, recipe_spell_id),
            FOREIGN KEY (user_profession_id) REFERENCES user_professions(id)
                ON DELETE CASCADE ON UPDATE CASCADE
        )`);
        await conn.query(`CREATE TABLE IF NOT EXISTS profession_data (
            skill_line_id INT UNSIGNED NOT NULL,
            skill_line_name VARCHAR(100) CHARACTER SET utf8mb4 NOT NULL,
            PRIMARY KEY (skill_line_id)
        )`);
        await conn.query(`CREATE TABLE IF NOT EXISTS profession_recipe_data (
            skill_line_id INT UNSIGNED NOT NULL,
            recipe_spell_id INT UNSIGNED NOT NULL,
            recipe_spell_icon_name VARCHAR(64) NOT NULL,
            PRIMARY KEY (skill_line_id, recipe_spell_id)
        )`);
        await conn.query(`CREATE TABLE IF NOT EXISTS profession_recipe_names (
            recipe_spell_id INT UNSIGNED NOT NULL,
            recipe_spell_name VARCHAR(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
            PRIMARY KEY (recipe_spell_id, recipe_spell_name)
        )`);
        newDbVersion = 2;
    }

    if (dbVersion < 3) {
        await conn.query("ALTER TABLE addon_slot_weights MODIFY COLUMN multiplier SMALLINT UNSIGNED NOT NULL;");
        await conn.query("ALTER TABLE addon_item_overrides MODIFY COLUMN multiplier SMALLINT UNSIGNED NOT NULL;");
        await conn.query("ALTER TABLE addon_roll_cats MODIFY COLUMN cost_percent SMALLINT UNSIGNED NOT NULL;");
        newDbVersion = 3;
    }

    if (dbVersion < 4) {
        await conn.query("DROP TABLE profession_recipe_names;");
        await conn.query(`CREATE TABLE IF NOT EXISTS profession_recipe_names (
            recipe_spell_id INT UNSIGNED NOT NULL,
            recipe_spell_name VARCHAR(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
            locale_name VARCHAR(4) NOT NULL,
            PRIMARY KEY (recipe_spell_id, locale_name)
        )`);
        newDbVersion = 4;
    }

    if (dbVersion < 5) {
        await conn.query("ALTER TABLE addon_roll_cats ADD COLUMN min_points_needed INT UNSIGNED NOT NULL;");
        await conn.query("ALTER TABLE addon_roll_cats ADD COLUMN need_roll TINYINT(1) UNSIGNED NOT NULL;");
        await conn.query("ALTER TABLE addon_roll_cats ADD COLUMN roll_type VARCHAR(15) NOT NULL;");
        newDbVersion = 5;
    }

    if (dbVersion < 6) {
        await conn.query("ALTER TABLE addon_roll_cats ADD COLUMN nocomp_cost_fixed SMALLINT UNSIGNED NOT NULL;");
        await conn.query("ALTER TABLE addon_roll_cats ADD COLUMN nocomp_cost_percent TINYINT UNSIGNED NOT NULL;");
        newDbVersion = 6;
    }

    // Planner updates do not affect profession data.
    const refreshProfessionData = dbVersion !== newDbVersion;
    if (dbVersion < 7) {
        for (const statement of plannerTables) await conn.query(statement);
    }
    if (dbVersion < 8) {
        await migratePlannerSpecs(conn);
    }
    if (dbVersion < 9) {
        await migrateSlotRoles(conn);
    }
    if (dbVersion < 10) {
        await migrateSlotSpecs(conn);
    }
    if (dbVersion < 11) {
        // Earlier upgrades need the snapshot to resolve the selected spec first.
        const [columns] = await conn.query<RowDataPacket[]>("SHOW COLUMNS FROM planner_slots LIKE 'specs'");
        if (columns.length) await conn.query("ALTER TABLE planner_slots DROP COLUMN specs");
        newDbVersion = 11;
    }

    if (dbVersion !== newDbVersion) {
        await conn.query("UPDATE settings SET svalue=? WHERE skey='database_version'", [newDbVersion]);
    }

    return {
        wasUpdated: dbVersion !== newDbVersion,
        oldVersion: dbVersion,
        newVersion: newDbVersion,
        refreshProfessionData,
    };
};
