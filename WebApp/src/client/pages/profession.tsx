import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import type { ApiProfessionRecipeEntry, ApiProfessionRes } from "@/shared/types";
import { useLoadOverlayCtx } from "../LoadOverlayProvider";
import { useToaster } from "../components/toaster/Toaster";
import { apiGet } from "../serverApi";
import type { ColumnDef } from "../components/table/Tablel";
import Tablel from "../components/table/Tablel";
import TextInput from "../components/form/TextInput";
import styles from "../styles/pageProfession.module.css";

const tableCols: ColumnDef<ApiProfessionRecipeEntry>[] = [
    {
        name: "Recipe",
        dataKey: "names",
        canSort: true,
        customSort: (a, b) => {
            return a.names[0].localeCompare(b.names[0]);
        },
        defaultSort: "asc",
        render: (rd) => rd.names[0],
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
    { name: "Spell ID", dataKey: "recipeSpellId" },
];

const ProfessionPage = (): JSX.Element => {
    const { skillLineId } = useParams<{ skillLineId: string }>();
    const [recipes, setRecipes] = useState<ApiProfessionRecipeEntry[] | null>(null);
    const [shownList, setShownList] = useState<ApiProfessionRecipeEntry[]>([]);
    const [search, setSearch] = useState<string>("");
    const [headingText, setHeadingText] = useState<string>("...");

    const loadctx = useLoadOverlayCtx();
    const toaster = useToaster();

    useEffect(() => {
        let active = true;
        const loadingKey = "fetchProfession";
        setRecipes(null);
        setSearch("");
        if (!skillLineId) return;

        loadctx.setLoading(loadingKey, "Loading profession...");
        apiGet<ApiProfessionRes>(`/api/professions/profession/${encodeURIComponent(skillLineId)}`)
            .then((result) => {
                if (!active) return;
                if (result.error) return toaster.addToast("Loading Profession Failed", result.error, "error");
                setRecipes(result.profession.recipes);
                setHeadingText(result.profession.skillLineName);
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

        const shownList: ApiProfessionRecipeEntry[] = [];
        for (const recipe of recipes) {
            if (!search) {
                shownList.push(recipe);
            } else {
                for (const name of recipe.names) {
                    const regexp = new RegExp(search, "i");
                    if (name.search(regexp) !== -1) {
                        shownList.push(recipe);
                        continue;
                    }
                }
            }
        }
        setShownList(shownList);
    }, [recipes, search]);

    return (
        <div>
            <h1 className="pageHeading">
                <Link to={"/professions"}>&lt; </Link>
                {headingText}
            </h1>
            <TextInput label="Search" value={search} onChange={(_, value) => setSearch(value)} dynamicWidth={true} />
            <Tablel columnDefs={tableCols} data={shownList}></Tablel>
        </div>
    );
};

export default ProfessionPage;
