import { useEffect, useMemo, useState } from "react";
import { Link, useParams } from "react-router-dom";
import type { ApiProfessionCharacter, ApiProfessionRecipeEntry, ApiProfessionRes } from "@/shared/types";
import { useLoadOverlayCtx } from "../LoadOverlayProvider";
import { useToaster } from "../components/toaster/Toaster";
import { apiGet } from "../serverApi";
import { config } from "../config";
import type { ColumnDef } from "../components/table/Tablel";
import Tablel from "../components/table/Tablel";
import TextInput from "../components/form/TextInput";
import styles from "../styles/pageProfession.module.css";

type ProfessionCharacterRow = ApiProfessionCharacter & { knownRecipeCount: number };
type RecipeTableEntry = ApiProfessionRecipeEntry & { locale: string };

const characterCols: ColumnDef<ProfessionCharacterRow>[] = [
    { name: "Name", dataKey: "characterName", canSort: true },
    { name: "Skill", dataKey: "skillLevel", canSort: true },
    { name: "Known Recipes", dataKey: "knownRecipeCount", canSort: true },
];

const recipeCols: ColumnDef<RecipeTableEntry>[] = [
    {
        name: "Recipe",
        dataKey: "names",
        canSort: true,
        customSort: (a, b) => {
            return a.names[a.locale].localeCompare(b.names[b.locale]);
        },
        defaultSort: "asc",
        render: (recipe) => (
            <a
                href={`https://www.wowhead.com/${config.wowheadBranch ? `${config.wowheadBranch}/` : ""}spell=${recipe.recipeSpellId}`}
                target="_blank"
                rel="noopener noreferrer"
            >
                {recipe.names[recipe.locale]}
            </a>
        ),
    },
    {
        name: "Known By",
        dataKey: "characters",
        render: (rd) => {
            if (rd.characters.length === 0) {
                return <span className={styles.unknownRecipe}>Not Known</span>;
            }
            return <span className={styles.knownRecipe}>{rd.characters.map((v) => v.characterName).join(", ")}</span>;
        },
    },
];

/**
 * Check if all keywords in search (seperatred by space) appear in the recipe's names.
 * @param search
 * @param recipe
 * @returns
 */
const recipeHasKeywords = (search: string, recipe: ApiProfessionRecipeEntry): boolean => {
    const keywords = search.split(" ");
    let foundKeywords = 0;
    for (const keyword of keywords) {
        for (const name of Object.values(recipe.names)) {
            const regexp = new RegExp(keyword.trim(), "i");
            if (name.search(regexp) !== -1) {
                foundKeywords++;
                break;
            }
        }
    }
    return foundKeywords === keywords.length;
};

const ProfessionPage = (): JSX.Element => {
    const { skillLineId } = useParams<{ skillLineId: string }>();
    const [recipes, setRecipes] = useState<ApiProfessionRecipeEntry[] | null>(null);
    const [characters, setCharacters] = useState<ApiProfessionCharacter[]>([]);
    const [defaultLocale, setDefaultLocale] = useState<string>("");
    const [shownList, setShownList] = useState<RecipeTableEntry[]>([]);
    const [search, setSearch] = useState<string>("");
    const [headingText, setHeadingText] = useState<string>("...");

    const loadctx = useLoadOverlayCtx();
    const toaster = useToaster();

    useEffect(() => {
        let active = true;
        const loadingKey = "fetchProfession";
        setRecipes(null);
        setCharacters([]);
        setSearch("");
        if (!skillLineId) return;

        loadctx.setLoading(loadingKey, "Loading profession...");
        apiGet<ApiProfessionRes>(`/api/professions/profession/${encodeURIComponent(skillLineId)}`)
            .then((result) => {
                if (!active) return;
                if (result.error) return toaster.addToast("Loading Profession Failed", result.error, "error");
                setRecipes(result.profession.recipes);
                setCharacters(result.profession.characters);
                setHeadingText(result.profession.skillLineName);
                setDefaultLocale(result.profession.defaultLocale);
            })
            .catch((error: unknown) => {
                if (!active) return;
                toaster.addToast(
                    "Loading Profession Failed",
                    error instanceof Error ? error.message : "Could not load profession.",
                    "error"
                );
            })
            .finally(() => {
                if (active) loadctx.removeLoading(loadingKey);
            });
        return () => {
            active = false;
            loadctx.removeLoading(loadingKey);
        };
    }, [skillLineId]);

    useEffect(() => {
        if (recipes === null) {
            setShownList([]);
            return;
        }

        const shownList: RecipeTableEntry[] = [];
        for (const recipe of recipes) {
            if (!search || recipeHasKeywords(search, recipe)) {
                shownList.push({ ...recipe, locale: defaultLocale });
            }
        }
        setShownList(shownList);
    }, [recipes, search]);

    const characterRows = useMemo<ProfessionCharacterRow[]>(() => {
        const knownRecipes = new Map<string, Set<number>>();
        for (const recipe of recipes ?? []) {
            for (const character of recipe.characters) {
                const key = JSON.stringify([character.userId, character.characterName]);
                let spellIds = knownRecipes.get(key);
                if (!spellIds) {
                    spellIds = new Set();
                    knownRecipes.set(key, spellIds);
                }
                spellIds.add(recipe.recipeSpellId);
            }
        }
        return characters.map((character) => ({
            ...character,
            knownRecipeCount: knownRecipes.get(JSON.stringify([character.userId, character.characterName]))?.size ?? 0,
        }));
    }, [characters, recipes]);

    return (
        <div>
            <h1 className="pageHeading">
                <Link to={"/professions"}>&lt; </Link>
                {headingText}
            </h1>
            <div className={styles.layout}>
                <section className={styles.characters}>
                    <h2 id="profession-characters-heading" className={styles.tableHeading}>
                        Characters
                    </h2>
                    <Tablel columnDefs={characterCols} data={characterRows} sortCol="characterName" sortDir="asc" />
                </section>
                <section className={styles.recipes}>
                    <h2 id="profession-recipes-heading" className={styles.tableHeading}>
                        Recipes
                    </h2>
                    <TextInput label="Search" value={search} onChange={(_, value) => setSearch(value)} dynamicWidth={true} />
                    <Tablel columnDefs={recipeCols} data={shownList}></Tablel>
                </section>
            </div>
        </div>
    );
};

export default ProfessionPage;
