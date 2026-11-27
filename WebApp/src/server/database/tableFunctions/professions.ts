import type { PoolConnection, ResultSetHeader, RowDataPacket } from "mysql2/promise";
import type {
    AddonProfessionExport,
    ApiProfessionCharacter,
    ApiProfessionEntry,
    ApiProfessionListEntry,
    ApiProfessionRecipeEntry,
} from "@/shared/types";
import { Logger } from "@/server/Logger";
import { getConnection, queryDb, querySelect, querySelectSingle } from "../database";
import type { DbDeleteResult, DbRowResult, DbRowsResult } from "../database";
import type { ProfessionDataRow, ProfessionRecipeDataRow, ProfessionRecipeNameRow, UserProfessionRow } from "../types";
import { getConfig } from "@/server/config";

const logger = new Logger("Professions DB");

export type ProfessionRecipeSearchName = ProfessionRecipeNameRow & { skill_line_id: number };

export function getProfessionRecipeNames(skillLineIds: number[]): Promise<DbRowsResult<ProfessionRecipeSearchName>> {
    if (!skillLineIds.length) return Promise.resolve({ rows: [] });
    return querySelect<ProfessionRecipeSearchName>(
        `SELECT recipes.skill_line_id, names.recipe_spell_id, names.recipe_spell_name
         FROM profession_recipe_data recipes
         JOIN profession_recipe_names names ON names.recipe_spell_id=recipes.recipe_spell_id
         WHERE recipes.skill_line_id IN (?)
         ORDER BY recipes.skill_line_id, names.recipe_spell_name, recipes.recipe_spell_id`,
        [skillLineIds]
    );
}

export async function searchProfessionRecipes(
    skillLineId: number,
    search: string
): Promise<DbRowsResult<ApiProfessionRecipeEntry>> {
    const text = search.trim();
    if (!text) return { rows: [] };
    const isSpellId = /^\d+$/.test(text) && Number(text) > 0 && Number(text) <= 0xffffffff;
    // Treat user-entered SQL wildcard characters as literal recipe-name characters.
    const pattern = "%" + text.toLowerCase().replace(/[!%_]/g, "!$&") + "%";
    const recipes = await querySelect<ProfessionRecipeDataRow>(
        `SELECT recipes.* FROM profession_recipe_data recipes
         WHERE recipes.skill_line_id=? AND ${
             isSpellId
                 ? "recipes.recipe_spell_id=?"
                 : `EXISTS (SELECT 1 FROM profession_recipe_names names
                    WHERE names.recipe_spell_id=recipes.recipe_spell_id
                    AND LOWER(names.recipe_spell_name) LIKE ? ESCAPE '!')`
         }
         ORDER BY (SELECT MIN(names.recipe_spell_name) FROM profession_recipe_names names
                   WHERE names.recipe_spell_id=recipes.recipe_spell_id), recipes.recipe_spell_id
         LIMIT 10`,
        [skillLineId, isSpellId ? Number(text) : pattern]
    );
    if (recipes.isError) return { isError: true, rows: [] };
    if (!recipes.rows.length) return { rows: [] };

    const spellIds = recipes.rows.map((recipe) => recipe.recipe_spell_id);
    const [names, characters] = await Promise.all([
        querySelect<ProfessionRecipeNameRow>(
            `SELECT * FROM profession_recipe_names
             WHERE recipe_spell_id IN (?) ORDER BY recipe_spell_id, recipe_spell_name`,
            [spellIds]
        ),
        querySelect<ApiRecipeLearnerRow>(
            `SELECT upr.recipe_spell_id, up.user_id, up.character_name, up.skill_level
             FROM user_professions up
             JOIN user_profession_recipes upr ON upr.user_profession_id=up.id
             WHERE up.skill_line_id=? AND upr.recipe_spell_id IN (?)
             ORDER BY up.character_name, up.user_id`,
            [skillLineId, spellIds]
        ),
    ]);
    if (names.isError || characters.isError) return { isError: true, rows: [] };

    const entries = new Map<number, ApiProfessionRecipeEntry>();
    for (const recipe of recipes.rows) {
        entries.set(recipe.recipe_spell_id, {
            recipeSpellId: recipe.recipe_spell_id,
            iconName: recipe.recipe_spell_icon_name,
            names: {},
            characters: [],
        });
    }
    for (const name of names.rows) {
        const recipeEntry = entries.get(name.recipe_spell_id);
        if (recipeEntry) recipeEntry.names[name.locale_name] = name.recipe_spell_name;
    }
    for (const character of characters.rows) {
        entries.get(character.recipe_spell_id)?.characters.push({
            userId: character.user_id,
            characterName: character.character_name,
            skillLevel: character.skill_level,
        });
    }
    return { rows: [...entries.values()] };
}

type ApiRecipeLearnerRow = Pick<UserProfessionRow, "user_id" | "character_name" | "skill_level"> & {
    recipe_spell_id: number;
};

export async function deleteUserProfession(
    userId: string,
    characterName: string,
    skillLineId: number
): Promise<DbDeleteResult> {
    try {
        // The recipe foreign key cascades the deletion in the same statement.
        const result = await queryDb<ResultSetHeader>(
            "DELETE FROM user_professions WHERE user_id=? AND character_name=? AND skill_line_id=?",
            [userId, characterName, skillLineId]
        );
        return { affectedRows: result.affectedRows };
    } catch (error) {
        logger.logError("Could not delete user profession.", error);
        return { isError: true, affectedRows: 0 };
    }
}

export async function updateUserProfession(
    userId: string,
    data: AddonProfessionExport
): Promise<{ professionId?: number; validationError?: string; isError?: boolean }> {
    let conn: PoolConnection | undefined;
    try {
        conn = await getConnection();
        await conn.beginTransaction();
        const [professions] = await conn.query<RowDataPacket[]>(
            "SELECT skill_line_id FROM profession_data WHERE skill_line_id=?",
            [data.skillLineId]
        );
        if (!professions.length) {
            await conn.rollback();
            return { validationError: "Unknown profession." };
        }
        if (data.recipeSpellIds.length) {
            const [recipes] = await conn.query<RowDataPacket[]>(
                "SELECT recipe_spell_id FROM profession_recipe_data WHERE skill_line_id=? AND recipe_spell_id IN (?)",
                [data.skillLineId, data.recipeSpellIds]
            );
            const knownRecipes = new Set(recipes.map((recipe) => Number(recipe.recipe_spell_id)));
            const unknown = data.recipeSpellIds.filter((id) => !knownRecipes.has(id));
            if (unknown.length) {
                await conn.rollback();
                return { validationError: `Unknown recipe spells for this profession: ${unknown.slice(0, 20).join(", ")}.` };
            }
        }

        // The unique character/profession key and this upsert serialize concurrent imports for the same entry.
        const [result] = await conn.query<ResultSetHeader>(
            `INSERT INTO user_professions (user_id, character_name, skill_line_id, skill_level) VALUES (?, ?, ?, ?)
             ON DUPLICATE KEY UPDATE id=LAST_INSERT_ID(id), skill_level=VALUES(skill_level)`,
            [userId, data.characterName, data.skillLineId, data.skillLevel]
        );
        const professionId = result.insertId;
        if (!professionId) throw new Error("Missing user profession ID after upsert");
        await conn.query("DELETE FROM user_profession_recipes WHERE user_profession_id=?", [professionId]);
        for (let offset = 0; offset < data.recipeSpellIds.length; offset += 500) {
            const rows = data.recipeSpellIds.slice(offset, offset + 500).map((id) => [professionId, id]);
            await conn.query("INSERT INTO user_profession_recipes (user_profession_id, recipe_spell_id) VALUES ?", [rows]);
        }
        await conn.commit();
        return { professionId };
    } catch (error) {
        logger.logError("Could not update user profession.", error);
        if (conn) {
            try {
                await conn.rollback();
            } catch (rollbackError) {
                logger.logError("Could not roll back user profession update.", rollbackError);
            }
        }
        return { isError: true };
    } finally {
        conn?.release();
    }
}

type ProfessionSummaryRow = ProfessionDataRow & {
    known_recipe_count: number | string;
    total_recipe_count: number | string;
};

export async function getProfessionList(): Promise<DbRowsResult<ApiProfessionListEntry>> {
    const [result, characters] = await Promise.all([
        querySelect<ProfessionSummaryRow>(
            `SELECT p.skill_line_id, p.skill_line_name,
                COUNT(DISTINCT known.recipe_spell_id) AS known_recipe_count,
                (SELECT COUNT(*) FROM profession_recipe_data all_recipes
                 WHERE all_recipes.skill_line_id=p.skill_line_id) AS total_recipe_count
         FROM profession_data p
         LEFT JOIN user_professions up ON up.skill_line_id=p.skill_line_id
         LEFT JOIN user_profession_recipes upr ON upr.user_profession_id=up.id
         LEFT JOIN profession_recipe_data known
             ON known.skill_line_id=p.skill_line_id AND known.recipe_spell_id=upr.recipe_spell_id
         GROUP BY p.skill_line_id, p.skill_line_name
         ORDER BY p.skill_line_name, p.skill_line_id`
        ),
        querySelect<Pick<UserProfessionRow, "user_id" | "character_name" | "skill_line_id" | "skill_level">>(
            `SELECT user_id, character_name, skill_line_id, skill_level FROM user_professions
             ORDER BY character_name, user_id`
        ),
    ]);
    if (result.isError || characters.isError) return { isError: true, rows: [] };
    const charactersByProfession = new Map<number, ApiProfessionCharacter[]>();
    for (const character of characters.rows) {
        let list = charactersByProfession.get(character.skill_line_id);
        if (!list) {
            list = [];
            charactersByProfession.set(character.skill_line_id, list);
        }
        list.push({ userId: character.user_id, characterName: character.character_name, skillLevel: character.skill_level });
    }
    return {
        rows: result.rows.map((row) => ({
            skillLineId: row.skill_line_id,
            skillLineName: row.skill_line_name,
            characters: charactersByProfession.get(row.skill_line_id) ?? [],
            knownRecipeCount: Number(row.known_recipe_count),
            totalRecipeCount: Number(row.total_recipe_count),
        })),
    };
}

export async function getProfessionDetails(skillLineId: number): Promise<DbRowResult<ApiProfessionEntry>> {
    const profession = await querySelectSingle<ProfessionDataRow>(
        "SELECT skill_line_id, skill_line_name FROM profession_data WHERE skill_line_id=?",
        [skillLineId]
    );
    if (profession.isError || !profession.row) return { isError: profession.isError };

    const [recipes, names, characters] = await Promise.all([
        querySelect<ProfessionRecipeDataRow>(
            "SELECT * FROM profession_recipe_data WHERE skill_line_id=? ORDER BY recipe_spell_id",
            [skillLineId]
        ),
        querySelect<ProfessionRecipeNameRow>(
            `SELECT * FROM profession_recipe_names names
             JOIN profession_recipe_data recipes ON recipes.recipe_spell_id=names.recipe_spell_id
             WHERE recipes.skill_line_id=? ORDER BY names.recipe_spell_id, names.recipe_spell_name`,
            [skillLineId]
        ),
        querySelect<UserProfessionRow & { recipe_spell_id: number | null }>(
            `SELECT up.*, upr.recipe_spell_id FROM user_professions up
             LEFT JOIN user_profession_recipes upr ON upr.user_profession_id=up.id
             WHERE up.skill_line_id=? ORDER BY up.character_name, up.user_id, upr.recipe_spell_id`,
            [skillLineId]
        ),
    ]);
    if (recipes.isError || names.isError || characters.isError) return { isError: true };

    const recipesById = new Map<number, ApiProfessionRecipeEntry>();
    for (const recipe of recipes.rows) {
        recipesById.set(recipe.recipe_spell_id, {
            recipeSpellId: recipe.recipe_spell_id,
            iconName: recipe.recipe_spell_icon_name,
            names: {},
            characters: [],
        });
    }
    for (const name of names.rows) {
        const recipeEntry = recipesById.get(name.recipe_spell_id);
        if (recipeEntry) recipeEntry.names[name.locale_name] = name.recipe_spell_name;
    }

    const charactersById = new Map<number, ApiProfessionCharacter>();
    for (const row of characters.rows) {
        let character = charactersById.get(row.id);
        if (!character) {
            character = { userId: row.user_id, characterName: row.character_name, skillLevel: row.skill_level };
            charactersById.set(row.id, character);
        }
        if (row.recipe_spell_id !== null) recipesById.get(row.recipe_spell_id)?.characters.push(character);
    }
    return {
        row: {
            skillLineId: profession.row.skill_line_id,
            skillLineName: profession.row.skill_line_name,
            characters: [...charactersById.values()],
            defaultLocale: getConfig().professionDataLocales[0],
            recipes: [...recipesById.values()],
        },
    };
}
