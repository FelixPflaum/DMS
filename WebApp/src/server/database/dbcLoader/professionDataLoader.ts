import type { PoolConnection } from "mysql2/promise";
import { Logger } from "@/server/Logger";
import { getConfig } from "@/server/config";
import { getConnection } from "../database";
import type { DbDataValue } from "../database";
import type { ProfessionDataRow, ProfessionRecipeDataRow, ProfessionRecipeNameRow } from "../types";
import { getSetting, setSetting } from "../tableFunctions/settings";
import { checkAndUpdateDb, dbcBranch, dbcLocales, getCurrentDbcBuild, getListfileIcons, loadDbc } from "./dbcUtil";

type Profession = { ID: number; SkillLineID: number };
type SkillLine = { ID: number; DisplayName_lang: string };
type SkillLineAbility = { ID: number; SkillLine: number; Spell: number; TrivialSkillLineRankHigh: number };
type SpellMisc = { ID: number; SpellID: number; DifficultyID: number; SpellIconFileDataID: number };
type SpellName = { ID: number; Name_lang: string };

async function insertRows(conn: PoolConnection, table: string, columns: string[], rows: DbDataValue[][]): Promise<void> {
    for (let start = 0; start < rows.length; start += 500) {
        await conn.query(`INSERT INTO ${table} (${columns.join(", ")}) VALUES ?`, [rows.slice(start, start + 500)]);
    }
}

async function update(logger: Logger, force: boolean, locales: string[]): Promise<boolean> {
    const { version } = await getCurrentDbcBuild("SkillLine");
    // Refresh older imports that used skill categories instead of the Profession table.
    const dataVersion = `${dbcBranch}:${version}:profession`;
    const installed = await getSetting("profDbVersion");
    if (installed.isError) throw new Error("Could not read profDbVersion");
    if (!force && installed.row?.svalue === dataVersion) {
        logger.log("Build is up to date.");
        return true;
    }
    logger.log(`Loading profession data for ${dataVersion}...`);

    // TODO: icons are wrong. The icon of the spell is not the correct icon for recipe spells. Instead the icon of the created item should be used if the effect of the spell is CREATE_ITEM. For other types (e.g. enchants?) the icon of the spell should be used.

    // Pin every table and locale to the same build, even if Wago publishes a new build mid-import.
    const professionRows = await loadDbc<Profession>("Profession", version, ["ID", "SkillLineID"]);
    const professionSkillLineIds = new Set([...professionRows.values()].map((profession) => profession.SkillLineID));
    const skillLines = await loadDbc<SkillLine>("SkillLine", version, ["ID", "DisplayName_lang"]);
    const abilities = await loadDbc<SkillLineAbility>("SkillLineAbility", version, [
        "ID",
        "SkillLine",
        "Spell",
        "TrivialSkillLineRankHigh",
    ]);
    const spellMisc = await loadDbc<SpellMisc>("SpellMisc", version, [
        "ID",
        "SpellID",
        "DifficultyID",
        "SpellIconFileDataID",
    ]);
    const iconNames = await getListfileIcons(logger);

    const professions = new Map<number, ProfessionDataRow>();
    for (const skill of skillLines.values()) {
        if (professionSkillLineIds.has(skill.ID) && skill.DisplayName_lang) {
            professions.set(skill.ID, { skill_line_id: skill.ID, skill_line_name: skill.DisplayName_lang });
        }
    }

    // SpellMisc.ID is a record ID, not a spell ID, and a spell can have difficulty variants.
    const miscBySpell = new Map<number, SpellMisc>();
    for (const misc of spellMisc.values()) {
        const previous = miscBySpell.get(misc.SpellID);
        if (!previous || misc.DifficultyID < previous.DifficultyID) miscBySpell.set(misc.SpellID, misc);
    }

    const recipes = new Map<string, ProfessionRecipeDataRow>();
    const namesBySpell = new Map<number, Map<string, string>>();
    for (const ability of abilities.values()) {
        if (!professions.has(ability.SkillLine)) continue;
        // Profession rank/utility spells have no recipe difficulty thresholds.
        if (ability.TrivialSkillLineRankHigh <= 0) continue;
        const misc = miscBySpell.get(ability.Spell);
        if (!misc) continue;
        const iconName = iconNames[misc.SpellIconFileDataID] ?? "";
        recipes.set(`${ability.SkillLine}:${ability.Spell}`, {
            skill_line_id: ability.SkillLine,
            recipe_spell_id: ability.Spell,
            recipe_spell_icon_name: iconName,
        });
        if (!namesBySpell.has(ability.Spell)) namesBySpell.set(ability.Spell, new Map<string, string>());
    }
    if (!professions.size || !recipes.size) throw new Error("No professions or recipes found in DBC data");

    // The names table stores distinct aliases, allowing searches in any locale without a locale column.
    for (const locale of locales) {
        logger.log(`Loading recipe names (${locale})...`);
        const spellNames = await loadDbc<SpellName>("SpellName", version, ["ID", "Name_lang"], locale);
        for (const [spellId, names] of namesBySpell) {
            const name = spellNames.get(spellId)?.Name_lang;
            if (name) names.set(locale, name);
        }
    }
    const names: ProfessionRecipeNameRow[] = [];
    for (const [spellId, aliases] of namesBySpell) {
        if (!aliases.size) throw new Error(`No names found for recipe ${spellId}`);
        for (const [locale, name] of aliases) {
            names.push({ recipe_spell_id: spellId, recipe_spell_name: name, locale_name: locale });
        }
    }

    // Replace only reference data, preserving all user profession/recipe exports.
    const conn = await getConnection();
    try {
        await conn.beginTransaction();
        await conn.query("DELETE FROM profession_recipe_names");
        await conn.query("DELETE FROM profession_recipe_data");
        await conn.query("DELETE FROM profession_data");
        await insertRows(
            conn,
            "profession_data",
            ["skill_line_id", "skill_line_name"],
            [...professions.values()].map((row) => [row.skill_line_id, row.skill_line_name])
        );
        await insertRows(
            conn,
            "profession_recipe_data",
            ["skill_line_id", "recipe_spell_id", "recipe_spell_icon_name"],
            [...recipes.values()].map((row) => [row.skill_line_id, row.recipe_spell_id, row.recipe_spell_icon_name])
        );
        await insertRows(
            conn,
            "profession_recipe_names",
            ["recipe_spell_id", "recipe_spell_name", "locale_name"],
            names.map((row) => [row.recipe_spell_id, row.recipe_spell_name, row.locale_name])
        );
        const versionResult = await setSetting("profDbVersion", dataVersion, conn);
        if (versionResult.isError) throw new Error("Could not update profDbVersion");
        const timeResult = await setSetting("profDbUpdated", Date.now().toString(), conn);
        if (timeResult.isError) throw new Error("Could not update profDbUpdated");
        const localesResult = await setSetting("profDbLocales", JSON.stringify([...locales].sort()), conn);
        if (localesResult.isError) throw new Error("Could not update profDbLocales");
        await conn.commit();
    } catch (error) {
        await conn.rollback();
        throw error;
    } finally {
        conn.release();
    }
    logger.log(`Loaded ${professions.size} professions, ${recipes.size} recipes and ${names.length} recipe names.`);
    return true;
}

export const checkAndUpdateProfessionDb = async (afterDbUpdate: boolean): Promise<void> => {
    const configuredLocales = getConfig().professionDataLocales;
    if (!Array.isArray(configuredLocales) || configuredLocales.length === 0) {
        throw new Error("Invalid professionDataLocales: expected a non-empty array of supported locales.");
    }
    for (const locale of configuredLocales) {
        if (typeof locale !== "string" || !dbcLocales.some((supported) => supported === locale)) {
            throw new Error(
                `Invalid professionDataLocales entry: ${JSON.stringify(locale)}. Supported locales: ${dbcLocales.join(", ")}`
            );
        }
    }
    const locales = [...new Set(configuredLocales)];
    const installedLocales = await getSetting("profDbLocales");
    if (installedLocales.isError) throw new Error("Could not read profDbLocales");
    // A changed locale selection must take effect even if the last build check was recent.
    await checkAndUpdateDb(
        new Logger("Profession DB"),
        "profDb",
        "professionforceupdate",
        (logger, force) => update(logger, force, locales),
        afterDbUpdate || installedLocales.row?.svalue !== JSON.stringify([...locales].sort())
    );
};
