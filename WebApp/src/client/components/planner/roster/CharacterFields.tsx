import type { RaidRole } from "@/shared/planner";
import { raidRoles, MAX_CHARACTER_NAME_LENGTH } from "@/shared/planner";
import { classData } from "@/shared/wow";
import { roleLabels } from "../PlannerControls";
import common from "@/client/styles/planner/planner.module.css";
import styles from "@/client/styles/planner/roster.module.css";
import type { RosterProps, EditorCharacter } from "./types";

type Props = Pick<RosterProps, "suggestions"> & {
    character: EditorCharacter;
    duplicate: boolean;
    removable: boolean;
    removeCharacter: (key: number) => void;
    changeCharacter: (key: number, change: Partial<EditorCharacter>) => void;
};

export default function CharacterFields({
    character,
    duplicate,
    removable,
    removeCharacter,
    changeCharacter,
    suggestions,
}: Props): JSX.Element {
    return (
        <fieldset className={common.fieldGrid}>
            <legend>{character.main ? "Main" : "Alt"}</legend>
            {removable && (
                <button
                    type="button"
                    className={`${common.removeButton} ${styles.removeCharacter}`}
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
                    maxLength={MAX_CHARACTER_NAME_LENGTH}
                    list="planner-loot-names"
                    value={character.name}
                    aria-invalid={duplicate}
                    onChange={(event) => {
                        const name = event.target.value;
                        const match = suggestions.find((entry) => entry.playerName === name);
                        changeCharacter(character.key, match ? { name, classId: match.classId } : { name });
                    }}
                />
                {duplicate && <span role="alert"> This name is already in use.</span>}
            </label>
            <label>
                Class{" "}
                <select
                    value={character.classId}
                    onChange={(event) => changeCharacter(character.key, { classId: Number(event.target.value) })}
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
                        const offspecs = character.roles.slice(1).filter((role) => role !== mainRole);
                        changeCharacter(character.key, { roles: [mainRole, ...offspecs] });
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
                <div className={common.actions} role="group" aria-label="Offspec roles">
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
            <div className={common.actions}>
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
    );
}
