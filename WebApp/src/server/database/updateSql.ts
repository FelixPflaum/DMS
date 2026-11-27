import type { PoolConnection, RowDataPacket } from "mysql2/promise";
import type { SettingsRow } from "./types";

export const updateDatabase = async (conn: PoolConnection): Promise<number> => {
    const [res] = await conn.query<RowDataPacket[]>("SELECT * FROM settings WHERE skey='database_version'");

    if (res.length == 0) {
        throw new Error("database_version settings entry doesn't exist!");
    }

    let dbVersion = parseInt((res[0] as SettingsRow).svalue);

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
        await conn.query("UPDATE settings SET svalue='2' WHERE skey='database_version'");
        dbVersion = 2;
    }

    if (dbVersion < 3) {
        await conn.query("ALTER TABLE addon_slot_weights MODIFY COLUMN multiplier SMALLINT UNSIGNED NOT NULL;");
        await conn.query("ALTER TABLE addon_item_overrides MODIFY COLUMN multiplier SMALLINT UNSIGNED NOT NULL;");
        await conn.query("ALTER TABLE addon_roll_cats MODIFY COLUMN cost_percent SMALLINT UNSIGNED NOT NULL;");
        dbVersion = 3;
    }

    return dbVersion;
};
