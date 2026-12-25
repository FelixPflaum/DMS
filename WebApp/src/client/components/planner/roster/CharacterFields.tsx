import { MAX_CHARACTER_NAME_LENGTH } from "@/shared/planner";
import { characterSpecs, classData } from "@/shared/wow";
import common from "@/client/styles/planner/planner.module.css";
import styles from "@/client/styles/planner/roster.module.css";
import type { RosterProps, EditorCharacter } from "./types";

const supportedClasses = new Set(characterSpecs.map((spec) => spec.class));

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
    const available = characterSpecs.filter((spec) => spec.class === character.classId);
    function selectClass(classId: number): Partial<EditorCharacter> {
        return classId === character.classId ? {} : { classId, specs: [] };
    }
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
                        changeCharacter(
                            character.key,
                            match && supportedClasses.has(match.classId) ? { name, ...selectClass(match.classId) } : { name }
                        );
                    }}
                />
                {duplicate && <span role="alert"> This name is already in use.</span>}
            </label>
            <label>
                Class{" "}
                <select
                    value={character.classId}
                    onChange={(event) => changeCharacter(character.key, selectClass(Number(event.target.value)))}
                >
                    {Object.entries(classData)
                        .filter(([id]) => supportedClasses.has(Number(id)))
                        .map(([id, entry]) => (
                            <option key={id} value={id}>
                                {entry.name}
                            </option>
                        ))}
                </select>
            </label>
            <label>
                Main spec
                <select
                    required
                    value={character.specs[0] ?? ""}
                    onChange={(event) => {
                        const mainSpec = Number(event.target.value);
                        const offspecs = character.specs.slice(1).filter((id) => id !== mainSpec);
                        changeCharacter(character.key, { specs: [mainSpec, ...offspecs] });
                    }}
                >
                    <option value="" disabled>
                        Select spec
                    </option>
                    {available.map(({ specId, name }) => (
                        <option key={specId} value={specId}>
                            {name}
                        </option>
                    ))}
                </select>
            </label>
            {character.specs.length > 0 && (
                <div className={common.actions} role="group" aria-label="Offspecs">
                    Offspecs
                    {available
                        .filter(({ specId }) => specId !== character.specs[0])
                        .map(({ specId, name }) => (
                            <label key={specId}>
                                <input
                                    type="checkbox"
                                    checked={character.specs.includes(specId)}
                                    onChange={(event) => {
                                        const specs = event.target.checked
                                            ? [...character.specs, specId]
                                            : character.specs.filter((item) => item !== specId);
                                        changeCharacter(character.key, { specs });
                                    }}
                                />{" "}
                                {name}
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
