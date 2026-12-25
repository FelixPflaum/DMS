import { useState } from "react";
import { memberLabel, resolveMember } from "../../../data/planner";
import type { RaidCharacter, RaidPlayer } from "@/shared/planner";
import { normalizeCharacterName } from "@/shared/planner";
import { ClassId } from "@/shared/wow";
import { PlannerDialog } from "../PlannerControls";
import common from "@/client/styles/planner/planner.module.css";
import styles from "@/client/styles/planner/roster.module.css";
import type { RosterProps, EditorCharacter } from "./types";
import CharacterFields from "./CharacterFields";
import DiscordMemberInput from "./DiscordMemberInput";

type PlayerDraft = {
    memberText?: string;
    discordId: string | null;
    id: number | null;
    revision: number;
    characters: EditorCharacter[];
    nextKey: number;
};

function blankCharacter(key: number, main: boolean): EditorCharacter {
    return { key, id: "", name: "", classId: ClassId.WARRIOR, roles: [], main };
}

function findDuplicateNames(players: RaidPlayer[], draft: PlayerDraft): Set<string> {
    const taken = new Set<string>();
    for (const player of players) {
        if (player.id === draft.id) continue;
        for (const character of player.characters) taken.add(normalizeCharacterName(character.name));
    }
    const duplicates = new Set<string>();
    for (const character of draft.characters) {
        const name = normalizeCharacterName(character.name);
        if (!name) continue;
        if (taken.has(name)) duplicates.add(name);
        taken.add(name);
    }
    return duplicates;
}

type Props = RosterProps & { player: RaidPlayer | null; close: () => void };

function initialDraft(player: RaidPlayer | null): PlayerDraft {
    const characters = player?.characters.map((character, key) => ({ ...character, key })) ?? [blankCharacter(0, true)];
    return {
        discordId: player?.discordId ?? null,
        id: player?.id ?? null,
        revision: player?.revision ?? 0,
        characters,
        nextKey: characters.length,
    };
}

function hasMainRole(character: EditorCharacter): character is EditorCharacter & RaidCharacter {
    return character.roles.length > 0;
}

export default function PlayerDialog({ players, player, directory, suggestions, busy, mutate, close }: Props): JSX.Element {
    const [draft, setDraft] = useState(() => initialDraft(player));
    const [error, setError] = useState("");
    const linked = draft.discordId ? directory.data?.members.find((member) => member.id === draft.discordId) : undefined;
    const initialMember = linked
        ? memberLabel(linked)
        : draft.discordId && !directory.loading
          ? `Unavailable member (${draft.discordId})`
          : "";
    const duplicates = findDuplicateNames(players, draft);
    const stale = draft.id !== null && players.find((player) => player.id === draft.id)?.revision !== draft.revision;
    function changeCharacter(key: number, change: Partial<EditorCharacter>): void {
        setError("");
        setDraft((current) => ({
            ...current,
            characters: current.characters.map((character) =>
                character.key === key ? { ...character, ...change } : change.main ? { ...character, main: false } : character
            ),
        }));
    }

    function removeCharacter(key: number): void {
        const characters = draft.characters.filter((character) => character.key !== key);
        if (characters.length && !characters.some((character) => character.main))
            characters[0] = { ...characters[0], main: true };
        setError("");
        setDraft({ ...draft, characters });
    }

    return (
        <PlannerDialog title={draft.id === null ? "Add player" : "Edit player"} close={() => !busy && close()}>
            <form
                className={styles.playerForm}
                onSubmit={async (event) => {
                    event.preventDefault();
                    if (stale || duplicates.size) return;
                    if (draft.characters.some((character) => !character.name.trim())) {
                        setError("Enter a name for each character.");
                        return;
                    }
                    if (!draft.characters.every(hasMainRole)) {
                        setError("Select a main role for each character.");
                        return;
                    }
                    const { id, revision, memberText = initialMember } = draft;
                    const record = id === null ? { id, revision: 0 as const } : { id, revision };
                    const characters = draft.characters.map(({ id, name, classId, main, roles }) => ({
                        id,
                        name,
                        classId,
                        main,
                        roles,
                    }));
                    const changed = memberText !== initialMember;
                    const member =
                        changed && memberText.trim() ? resolveMember(directory.data?.members ?? [], memberText) : undefined;
                    if (changed && memberText.trim() && !member) {
                        setError("Select an allowed Discord member from the suggestions or clear the field.");
                        return;
                    }
                    const discordId = changed ? (member?.id ?? null) : undefined;
                    setError("");
                    if (await mutate("/roster/save", { ...record, characters, discordId }, setError)) close();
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
                <fieldset className={common.formFields} disabled={busy}>
                    <DiscordMemberInput
                        directory={directory}
                        value={draft.memberText ?? initialMember}
                        onChange={(memberText) => {
                            setDraft({ ...draft, memberText });
                            setError("");
                        }}
                    />
                    {draft.characters.map((character) => (
                        <CharacterFields
                            key={character.key}
                            character={character}
                            duplicate={duplicates.has(normalizeCharacterName(character.name))}
                            removable={draft.characters.length > 1}
                            suggestions={suggestions}
                            changeCharacter={changeCharacter}
                            removeCharacter={removeCharacter}
                        />
                    ))}
                    <div className={common.actions}>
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
                    <div className={common.actions}>
                        <button className="button" type="submit" disabled={stale || !!duplicates.size}>
                            Save player
                        </button>
                        <button className="button" type="button" onClick={() => close()}>
                            Cancel
                        </button>
                    </div>
                </fieldset>
            </form>
        </PlannerDialog>
    );
}
