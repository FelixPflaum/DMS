import { useState } from "react";
import type { RaidCharacter, RaidPlayer, RaidRole } from "@/shared/planner";
import type { ApiPlayerEntry } from "@/shared/types";
import { raidRoles } from "@/shared/planner";
import { ClassId, classData } from "@/shared/wow";
import type { PlannerActions } from "./PlannerControls";
import { CharacterLabel, mainName, PlannerDialog, roleLabels, RoleIcons } from "./PlannerControls";
import styles from "../../styles/pagePlanner.module.css";

type Props = PlannerActions & { players: RaidPlayer[]; suggestions: Pick<ApiPlayerEntry, "playerName" | "classId">[] };
type EditorCharacter = RaidCharacter & { key: number };
type PlayerDraft = { id: number | null; revision: number; characters: EditorCharacter[]; nextKey: number };
const columns = ["Player", "Character", "Roles", "Type"] as const;
type SortColumn = (typeof columns)[number];

function rosterRows(players: RaidPlayer[], column: SortColumn, descending: boolean) {
    const rows = players.flatMap((player) => {
        const owner = mainName(player);
        return player.characters.map((character) => ({
            player,
            character,
            rowSpan: 0,
            Player: owner,
            Character: character.name,
            Roles: roleLabels[character.roles[0]],
            Type: character.main ? "Main" : "Alt",
        }));
    });
    rows.sort((a, b) => {
        const order = a[column].localeCompare(b[column]);
        if (order) return descending ? -order : order;
        return (
            a.Player.localeCompare(b.Player) ||
            Number(b.character.main) - Number(a.character.main) ||
            a.Character.localeCompare(b.Character)
        );
    });
    let first = 0;
    rows.forEach((row, index) => {
        if (row.player.id !== rows[first].player.id) first = index;
        rows[first].rowSpan++;
    });
    return rows;
}

function blankCharacter(key: number, main: boolean): EditorCharacter {
    return { key, id: "", name: "", classId: ClassId.WARRIOR, roles: [], main };
}

function findDuplicateNames(players: RaidPlayer[], draft: PlayerDraft): Set<string> {
    const taken = new Set<string>();
    for (const player of players) {
        if (player.id === draft.id) continue;
        for (const character of player.characters) taken.add(character.name.trim().toLowerCase());
    }
    const duplicates = new Set<string>();
    for (const character of draft.characters) {
        const name = character.name.trim().toLowerCase();
        if (!name) continue;
        if (taken.has(name)) duplicates.add(name);
        taken.add(name);
    }
    return duplicates;
}

function shortenName(fullName: string) {
    if (fullName.length < 6) return fullName;
    return fullName.split(" ")[0];
}

export default function Roster({ players, suggestions, canManage, busy, mutate }: Props): JSX.Element {
    const [draft, setDraft] = useState<PlayerDraft>();
    const [error, setError] = useState("");
    const [sort, setSort] = useState<{ column: SortColumn; descending: boolean }>({ column: "Player", descending: false });
    const rows = rosterRows(players, sort.column, sort.descending);
    const counts = { tank: 0, heal: 0, dps: 0 };
    for (const { character } of rows) {
        if (character.main) counts[character.roles[0]]++;
    }
    const duplicates = draft && findDuplicateNames(players, draft);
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
            <div className={styles.rosterOverview}>
                <strong>Players: {players.length}</strong>
                <span>
                    <RoleIcons roles={["tank"]} /> Tanks: {counts.tank}
                </span>
                <span>
                    <RoleIcons roles={["heal"]} /> Healers: {counts.heal}
                </span>
                <span>
                    <RoleIcons roles={["dps"]} /> DPS: {counts.dps}
                </span>
            </div>
            {players.length ? (
                <div className={styles.tableScroll}>
                    <table className={styles.table}>
                        <thead>
                            <tr>
                                {columns.map((column) => (
                                    <th
                                        key={column}
                                        scope="col"
                                        aria-sort={
                                            sort.column === column
                                                ? sort.descending
                                                    ? "descending"
                                                    : "ascending"
                                                : undefined
                                        }
                                    >
                                        <button
                                            type="button"
                                            className={styles.sortHeader}
                                            onClick={() =>
                                                setSort({ column, descending: sort.column === column && !sort.descending })
                                            }
                                        >
                                            {column}{" "}
                                            <span aria-hidden="true">
                                                {sort.column === column ? (sort.descending ? "↓" : "↑") : "↕"}
                                            </span>
                                        </button>
                                    </th>
                                ))}
                                {canManage && <th>Actions</th>}
                            </tr>
                        </thead>
                        <tbody>
                            {rows.map(({ player, character, Player, Type, rowSpan }) => (
                                <tr key={character.id}>
                                    {rowSpan > 0 && <th rowSpan={rowSpan}>{shortenName(Player)}</th>}
                                    <td>
                                        <CharacterLabel name={character.name} classId={character.classId} />
                                    </td>
                                    <td>
                                        <RoleIcons roles={character.roles} />
                                    </td>
                                    <td>{Type}</td>
                                    {canManage && rowSpan > 0 && (
                                        <td rowSpan={rowSpan}>
                                            <div className={styles.actions}>
                                                <button className="button" disabled={busy} onClick={() => open(player)}>
                                                    Edit
                                                </button>
                                                {(character.main || rowSpan > 1) && (
                                                    <button
                                                        className={`button ${styles.deletePlayer}`}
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
                                                )}
                                            </div>
                                        </td>
                                    )}
                                </tr>
                            ))}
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
                        className={styles.playerForm}
                        onSubmit={async (event) => {
                            event.preventDefault();
                            if (stale || duplicates?.size) return;
                            if (draft.characters.some((character) => !character.name.trim())) {
                                setError("Enter a name for each character.");
                                return;
                            }
                            if (draft.characters.some((character) => !character.roles.length)) {
                                setError("Select a main role for each character.");
                                return;
                            }
                            const { id, revision, characters } = draft;
                            setError("");
                            if (await mutate("/roster/save", { id, revision, characters }, setError)) setDraft(undefined);
                        }}
                    >
                        {error && <p role="alert">{error}</p>}
                        {stale && !busy && (
                            <p role="alert">
                                This player was edited or deleted. Cancel and reopen the player to see the latest data.
                            </p>
                        )}
                        <datalist id="planner-loot-names">
                            {suggestions.map(({ playerName }) => (
                                <option key={playerName} value={playerName} />
                            ))}
                        </datalist>
                        <fieldset className={styles.formFields} disabled={busy}>
                            {draft.characters.map((character) => (
                                <fieldset key={character.key} className={styles.characterEditor}>
                                    <legend>{character.main ? "Main" : "Alt"}</legend>
                                    {draft.characters.length > 1 && (
                                        <button
                                            type="button"
                                            className={styles.removeCharacter}
                                            aria-label={`Remove character ${character.name.trim() || (character.main ? "Main" : "Alt")}`}
                                            title="Remove character"
                                            onClick={() => removeCharacter(character.key)}
                                        >
                                            ×
                                        </button>
                                    )}
                                    <label>
                                        Name{" "}
                                        <input
                                            required
                                            maxLength={25}
                                            list="planner-loot-names"
                                            value={character.name}
                                            aria-invalid={duplicates?.has(character.name.trim().toLowerCase())}
                                            onChange={(event) => {
                                                const name = event.target.value;
                                                const match = suggestions.find((entry) => entry.playerName === name);
                                                changeCharacter(
                                                    character.key,
                                                    match ? { name, classId: match.classId } : { name }
                                                );
                                                setError("");
                                            }}
                                        />
                                        {duplicates?.has(character.name.trim().toLowerCase()) && (
                                            <span role="alert"> This name is already in use.</span>
                                        )}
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
                                    <label>
                                        Main role
                                        <select
                                            required
                                            value={character.roles[0] ?? ""}
                                            onChange={(event) => {
                                                const mainRole = event.target.value as RaidRole;
                                                const offspecs = character.roles
                                                    .slice(1)
                                                    .filter((role) => role !== mainRole);
                                                changeCharacter(character.key, { roles: [mainRole, ...offspecs] });
                                                setError("");
                                            }}
                                        >
                                            <option value="" disabled>
                                                Select role
                                            </option>
                                            {raidRoles.map((role) => (
                                                <option key={role} value={role}>
                                                    {roleLabels[role]}
                                                </option>
                                            ))}
                                        </select>
                                    </label>
                                    {character.roles.length > 0 && (
                                        <div className={styles.actions} role="group" aria-label="Offspec roles">
                                            Offspecs
                                            {raidRoles
                                                .filter((role) => role !== character.roles[0])
                                                .map((role) => (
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
                                    )}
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
                                    </div>
                                </fieldset>
                            ))}
                            <div className={styles.actions}>
                                <button
                                    type="button"
                                    className={styles.addAltButton}
                                    onClick={() =>
                                        setDraft({
                                            ...draft,
                                            nextKey: draft.nextKey + 1,
                                            characters: [...draft.characters, blankCharacter(draft.nextKey, false)],
                                        })
                                    }
                                >
                                    <span>+</span> Add character
                                </button>
                            </div>
                            <div className={styles.actions}>
                                <button className="button" type="submit" disabled={stale || !!duplicates?.size}>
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
