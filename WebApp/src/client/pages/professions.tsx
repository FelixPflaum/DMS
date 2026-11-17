import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import type { FormEventHandler } from "react";
import type {
    ApiProfessionDeleteReq,
    ApiProfessionListEntry,
    ApiProfessionListRes,
    ApiProfessionUpdateRes,
    ApiResponse,
} from "@/shared/types";
import { useAuthContext } from "../AuthProvider";
import { useLoadOverlayCtx } from "../LoadOverlayProvider";
import type { ColumnDef } from "../components/table/Tablel";
import Tablel from "../components/table/Tablel";
import { useToaster } from "../components/toaster/Toaster";
import { apiGet, apiPost } from "../serverApi";
import formStyles from "../components/form/form.module.css";

type CharacterProfession = {
    characterName: string;
    skillLineId: number;
    skillLineName: string;
    skillLevel: number;
};

const characterColumns: ColumnDef<CharacterProfession>[] = [
    { name: "Character", dataKey: "characterName" },
    {
        name: "Profession",
        dataKey: "skillLineName",
        render: (profession) => <Link to={`/profession/${profession.skillLineId}`}>{profession.skillLineName}</Link>,
    },
    { name: "Skill", dataKey: "skillLevel" },
];

const professionColumns: ColumnDef<ApiProfessionListEntry>[] = [
    {
        name: "Profession",
        dataKey: "skillLineName",
        render: (profession) => <Link to={`/profession/${profession.skillLineId}`}>{profession.skillLineName}</Link>,
    },
    { name: "Characters", dataKey: "characters", render: (profession) => profession.characters.length.toString() },
    { name: "Known Recipes", dataKey: "knownRecipeCount" },
    { name: "Total Recipes", dataKey: "totalRecipeCount" },
];

const ProfessionsPage = (): JSX.Element => {
    const [professions, setProfessions] = useState<ApiProfessionListEntry[] | null>(null);
    const [exportString, setExportString] = useState("");
    const [isSending, setIsSending] = useState(false);
    const [isDeleting, setIsDeleting] = useState(false);
    const [refreshKey, setRefreshKey] = useState(0);
    const { user } = useAuthContext();
    const loadctx = useLoadOverlayCtx();
    const toaster = useToaster();

    useEffect(() => {
        let active = true;
        const loadingKey = "fetchProfessions";
        setProfessions(null);
        loadctx.setLoading(loadingKey, "Loading professions...");
        apiGet<ApiProfessionListRes>("/api/professions/list")
            .then((result) => {
                if (!active) return;
                if (result.error) return toaster.addToast("Loading Professions Failed", result.error, "error");
                setProfessions(result.list);
            })
            .catch((error: unknown) => {
                if (!active) return;
                toaster.addToast(
                    "Loading Professions Failed",
                    error instanceof Error ? error.message : "Could not load professions.",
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
    }, [refreshKey]);

    const deleteProfession = async (entry: CharacterProfession, button: HTMLButtonElement): Promise<void> => {
        if (isDeleting || isSending) return;
        if (!confirm(`Delete ${entry.skillLineName} for ${entry.characterName}, including all imported recipes?`)) return;

        button.disabled = true;
        setIsDeleting(true);
        loadctx.setLoading("deleteProfession", "Deleting profession entry...");
        try {
            const request: ApiProfessionDeleteReq = { characterName: entry.characterName, skillLineId: entry.skillLineId };
            const result = await apiPost<ApiResponse>("/api/professions/delete", request);
            if (result.error) return toaster.addToast("Deleting Profession Failed", result.error, "error");
            toaster.addToast(
                "Profession Deleted",
                `${entry.skillLineName} for ${entry.characterName} was deleted.`,
                "success"
            );
            setRefreshKey((key) => key + 1);
        } catch (error: unknown) {
            toaster.addToast(
                "Deleting Profession Failed",
                error instanceof Error ? error.message : "Could not delete profession entry.",
                "error"
            );
        } finally {
            button.disabled = false;
            setIsDeleting(false);
            loadctx.removeLoading("deleteProfession");
        }
    };

    const onSubmit: FormEventHandler<HTMLFormElement> = async (event) => {
        event.preventDefault();
        const input = exportString.trim();
        if (isSending || isDeleting || !input) return;

        setIsSending(true);
        loadctx.setLoading("updateProfessions", "Updating profession data...");
        try {
            const result = await apiPost<ApiProfessionUpdateRes>("/api/professions/update", { input });
            if (result.error) return toaster.addToast("Updating Professions Failed", result.error, "error");
            setExportString("");
            toaster.addToast("Professions Updated", `Profession data saved for ${result.characterName}.`, "success");
            setRefreshKey((key) => key + 1);
        } catch (error: unknown) {
            toaster.addToast(
                "Updating Professions Failed",
                error instanceof Error ? error.message : "Could not update profession data.",
                "error"
            );
        } finally {
            setIsSending(false);
            loadctx.removeLoading("updateProfessions");
        }
    };

    const ownProfessionsByEntry = new Map<string, CharacterProfession>();
    for (const profession of professions ?? []) {
        for (const character of profession.characters) {
            if (character.userId !== user?.loginId) continue;
            // Each character/skill-line pair is an independent row and delete target.
            const key = JSON.stringify([character.characterName, profession.skillLineId]);
            ownProfessionsByEntry.set(key, {
                characterName: character.characterName,
                skillLineId: profession.skillLineId,
                skillLineName: profession.skillLineName,
                skillLevel: character.skillLevel,
            });
        }
    }
    const ownProfessions = [...ownProfessionsByEntry.values()].sort(
        (a, b) => a.characterName.localeCompare(b.characterName) || a.skillLineName.localeCompare(b.skillLineName)
    );

    return (
        <div>
            <h1 className="pageHeading">Professions</h1>
            <section aria-labelledby="available-professions-heading">
                <Tablel
                    columnDefs={professionColumns}
                    data={[...(professions ?? [])]}
                    sortCol="skillLineName"
                    sortDir="asc"
                />
                {professions && professions.length === 0 ? <p>No professions available.</p> : null}
            </section>
            {user ? (
                <section aria-labelledby="your-professions-heading">
                    <h2 id="your-professions-heading">Your Professions</h2>
                    {professions && ownProfessions.length === 0 ? (
                        <p>No professions imported for your characters yet.</p>
                    ) : (
                        <Tablel
                            columnDefs={characterColumns}
                            data={ownProfessions}
                            sortCol="characterName"
                            sortDir="asc"
                            actions={[{ name: "Delete", style: "red", onClick: deleteProfession }]}
                        />
                    )}
                    <h3>Add or update</h3>
                    <form onSubmit={onSubmit}>
                        <div className={formStyles.inputWrap}>
                            <label className={formStyles.inputLabel} htmlFor="profession-export">
                                Export string
                            </label>
                            <input
                                id="profession-export"
                                className={formStyles.input}
                                value={exportString}
                                onChange={(event) => setExportString(event.currentTarget.value)}
                                disabled={isSending || isDeleting}
                                required
                                autoComplete="off"
                                spellCheck={false}
                            />
                        </div>
                        <button type="submit" className="button" disabled={isSending || isDeleting || !exportString.trim()}>
                            Send
                        </button>
                    </form>
                </section>
            ) : null}
        </div>
    );
};

export default ProfessionsPage;
