import { useState } from "react";
import type { RaidCharacter, RaidPlayer } from "@/shared/planner";
import { raidRoles } from "@/shared/planner";
import { ClassId, classData } from "@/shared/wow";
import type { PlannerActions } from "./PlannerControls";
import { CharacterLabel, mainName, PlannerDialog, roleLabels, RoleIcons } from "./PlannerControls";
import styles from "../../styles/pagePlanner.module.css";

type Props = PlannerActions & { players: RaidPlayer[]; suggestions: string[] };
type EditorCharacter = RaidCharacter & { key: number };
type PlayerDraft = { id: number | null; revision: number; characters: EditorCharacter[]; nextKey: number };

function blankCharacter(key: number, main: boolean): EditorCharacter {
    return { key, id: "", name: "", classId: ClassId.WARRIOR, roles: [], main };
}

export default function Roster({ players, suggestions, canManage, busy, error: serverError, mutate }: Props): JSX.Element {
    const [draft, setDraft] = useState<PlayerDraft>();
    const [error, setError] = useState("");
    const stale =
        !!draft && draft.id !== null && players.find((player) => player.id === draft.id)?.revision !== draft.revision;

    function open(player?: RaidPlayer): void {
        setError("");
        const characters = player?.characters.map((character, key) => ({ ...character, key })) ?? [blankCharacter(0, true)];
        setDraft({ id: player?.id ?? null, revision: player?.revision ?? 0, characters, nextKey: characters.length });
    }

    function changeCharacter(key: number, change: Partial<RaidCharacter>): void {
        setDraft(
            (current) =>
                current && {
                    ...current,
                    characters: current.characters.map((character) =>
                        character.key === key
                            ? { ...character, ...change }
                            : change.main
                              ? { ...character, main: false }
                              : character
                    ),
                }
        );
    }

    function removeCharacter(key: number): void {
        if (!draft) return;
        const characters = draft.characters.filter((character) => character.key !== key);
        if (characters.length && !characters.some((character) => character.main))
            characters[0] = { ...characters[0], main: true };
        setDraft({ ...draft, characters });
    }

    return (
        <section>
            <div className={styles.toolbar}>
                <h2>Roster</h2>
                {canManage && (
                    <button className="button" disabled={busy} onClick={() => open()}>
                        Add player
                    </button>
                )}
            </div>
            {players.length ? (
                <div className={styles.tableScroll}>
                    <table className={styles.table}>
                        <thead>
                            <tr>
                                <th>Player</th>
                                <th>Character</th>
                                <th>Roles</th>
                                <th>Type</th>
                                {canManage && <th>Actions</th>}
                            </tr>
                        </thead>
                        <tbody>
                            {players.flatMap((player) =>
                                player.characters.map((character, index) => (
                                    <tr key={character.id}>
                                        <th scope="row">{mainName(player)}</th>
                                        <td>
                                            <CharacterLabel name={character.name} classId={character.classId} />
                                        </td>
                                        <td>
                                            <RoleIcons roles={character.roles} />
                                        </td>
                                        <td>{character.main ? "Main" : "Alt"}</td>
                                        {canManage &&
                                            (index === 0 ? (
                                                <td rowSpan={player.characters.length}>
                                                    <div className={styles.actions}>
                                                        <button
                                                            className="button"
                                                            disabled={busy}
                                                            onClick={() => open(player)}
                                                        >
                                                            Edit
                                                        </button>
                                                        <button
                                                            className="button"
                                                            disabled={busy}
                                                            onClick={() => {
                                                                if (
                                                                    confirm(
                                                                        `Delete ${mainName(player)} and their attendance entries?`
                                                                    )
                                                                ) {
                                                                    mutate("/roster/delete", {
                                                                        id: player.id,
                                                                        revision: player.revision,
                                                                    });
                                                                }
                                                            }}
                                                        >
                                                            Delete
                                                        </button>
                                                    </div>
                                                </td>
                                            ) : null)}
                                    </tr>
                                ))
                            )}
                        </tbody>
                    </table>
                </div>
            ) : (
                <p>No roster players yet.</p>
            )}
            {draft && (
                <PlannerDialog
                    title={draft.id === null ? "Add player" : "Edit player"}
                    close={() => !busy && setDraft(undefined)}
                >
                    <form
                        onSubmit={async (event) => {
                            event.preventDefault();
                            if (stale) return;
                            if (draft.characters.some((character) => !character.roles.length)) {
                                setError("Select at least one role for each character.");
                                return;
                            }
                            const { id, revision, characters } = draft;
                            if (await mutate("/roster/save", { id, revision, characters })) setDraft(undefined);
                        }}
                    >
                        {error && <p role="alert">{error}</p>}
                        {serverError && <p role="alert">{serverError}</p>}
                        {stale && !busy && (
                            <p role="alert">
                                This player was edited or deleted. Cancel and reopen the player to see the latest data.
                            </p>
                        )}
                        <datalist id="planner-loot-names">
                            {suggestions.map((name) => (
                                <option key={name} value={name} />
                            ))}
                        </datalist>
                        <fieldset className={styles.formFields} disabled={busy}>
                            <legend>Characters</legend>
                            {draft.characters.map((character) => (
                                <fieldset key={character.key} className={styles.characterEditor}>
                                    <legend>{character.main ? "Main" : "Alt"}</legend>
                                    <label>
                                        Name{" "}
                                        <input
                                            required
                                            maxLength={25}
                                            list="planner-loot-names"
                                            value={character.name}
                                            onChange={(event) =>
                                                changeCharacter(character.key, { name: event.target.value })
                                            }
                                        />
                                    </label>
                                    <label>
                                        Class{" "}
                                        <select
                                            value={character.classId}
                                            onChange={(event) =>
                                                changeCharacter(character.key, { classId: Number(event.target.value) })
                                            }
                                        >
                                            {Object.entries(classData).map(([id, entry]) => (
                                                <option key={id} value={id}>
                                                    {entry.name}
                                                </option>
                                            ))}
                                        </select>
                                    </label>
                                    <div className={styles.actions}>
                                        {raidRoles.map((role) => (
                                            <label key={role}>
                                                <input
                                                    type="checkbox"
                                                    checked={character.roles.includes(role)}
                                                    onChange={(event) => {
                                                        const roles = event.target.checked
                                                            ? [...character.roles, role]
                                                            : character.roles.filter((item) => item !== role);
                                                        changeCharacter(character.key, { roles });
                                                    }}
                                                />{" "}
                                                {roleLabels[role]}
                                            </label>
                                        ))}
                                    </div>
                                    <div className={styles.actions}>
                                        <label>
                                            <input
                                                type="radio"
                                                name="main-character"
                                                checked={character.main}
                                                onChange={() => changeCharacter(character.key, { main: true })}
                                            />{" "}
                                            Main character
                                        </label>
                                        {draft.characters.length > 1 && (
                                            <button
                                                type="button"
                                                className="button"
                                                onClick={() => removeCharacter(character.key)}
                                            >
                                                Remove character
                                            </button>
                                        )}
                                    </div>
                                </fieldset>
                            ))}
                            <div className={styles.actions}>
                                <button
                                    type="button"
                                    className="button"
                                    onClick={() =>
                                        setDraft({
                                            ...draft,
                                            nextKey: draft.nextKey + 1,
                                            characters: [...draft.characters, blankCharacter(draft.nextKey, false)],
                                        })
                                    }
                                >
                                    Add alt
                                </button>
                                <button className="button" type="submit" disabled={stale}>
                                    Save player
                                </button>
                                <button className="button" type="button" onClick={() => setDraft(undefined)}>
                                    Cancel
                                </button>
                            </div>
                        </fieldset>
                    </form>
                </PlannerDialog>
            )}
        </section>
    );
}
