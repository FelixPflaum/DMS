import type { CharacterRole } from "@/shared/wow";
import { useState } from "react";
import type { AttendanceEntry, RaidPlayer, RaidSlot } from "@/shared/planner";
import { mainCharacter, characterRoles, specRole, ROLE_ORDER } from "@/shared/planner";
import { classData } from "@/shared/wow";
import { CharacterLabel } from "../PlannerControls";
import { roleLabels } from "../formatting";
import common from "@/client/styles/planner/planner.module.css";
import styles from "@/client/styles/planner/setups.module.css";

import type { PoolChoice, DragSource } from "./types";

type PoolActions = {
    add: (choice: PoolChoice) => void;
    drag: (event: React.DragEvent, source: DragSource) => void;
};
const poolTypes = ["Mains", "Alts", "Both"] as const;

export default function CharacterPool({
    players,
    slots,
    absent,
    actions,
}: {
    players: RaidPlayer[];
    slots: RaidSlot[];
    absent: Map<number, AttendanceEntry>;
    actions?: PoolActions;
}): JSX.Element {
    const [roles, setRoles] = useState<CharacterRole[]>([]);
    const [type, setType] = useState<(typeof poolTypes)[number]>("Mains");
    const assigned = new Map(slots.map((slot) => [slot.playerId, slot]));
    const characters = players
        .flatMap((player) =>
            player.characters
                .filter(
                    (character) =>
                        character.id !== assigned.get(player.id)?.characterId &&
                        (type === "Both" || character.main === (type === "Mains")) &&
                        (!roles.length || characterRoles(character).some((role) => roles.includes(role)))
                )
                .map((character) => ({ player, character, absence: absent.get(player.id) }))
        )
        .sort(
            (a, b) =>
                Number(!!a.absence) - Number(!!b.absence) ||
                ROLE_ORDER.indexOf(specRole(a.character.specs[0])) - ROLE_ORDER.indexOf(specRole(b.character.specs[0])) ||
                classData[a.character.classId].name.localeCompare(classData[b.character.classId].name) ||
                a.character.name.localeCompare(b.character.name)
        );

    function toggleRole(role: CharacterRole): void {
        const next = roles.includes(role) ? roles.filter((item) => item !== role) : [...roles, role];
        setRoles(next.length === ROLE_ORDER.length ? [] : next);
    }

    return (
        <>
            <div className={common.toolbar}>
                <h3>Character pool</h3>
                <div className={styles.poolFilters} role="group" aria-label="Main or offspec roles">
                    <button type="button" className="button" aria-pressed={!roles.length} onClick={() => setRoles([])}>
                        All roles
                    </button>
                    {ROLE_ORDER.map((role) => (
                        <button
                            type="button"
                            className="button"
                            key={role}
                            aria-pressed={roles.includes(role)}
                            onClick={() => toggleRole(role)}
                        >
                            {roleLabels[role]}
                        </button>
                    ))}
                </div>
                <div className={styles.poolFilters} role="group" aria-label="Character type">
                    {poolTypes.map((option) => (
                        <button
                            type="button"
                            className="button"
                            key={option}
                            aria-pressed={type === option}
                            onClick={() => setType(option)}
                        >
                            {option}
                        </button>
                    ))}
                </div>
            </div>
            {characters.length ? (
                <ul className={styles.pool}>
                    {characters.map(({ player, character, absence }) => {
                        const previous = assigned.get(player.id);
                        const choice = { character, previous };
                        const label = (
                            <CharacterLabel
                                name={character.name}
                                specId={character.specs[0]}
                                offspecs={character.specs.slice(1)}
                                owner={character.main ? null : mainCharacter(player).name}
                            />
                        );
                        return (
                            <li
                                key={character.id}
                                data-absent={absence ? true : undefined}
                                data-assigned={previous ? true : undefined}
                            >
                                {actions ? (
                                    <button
                                        type="button"
                                        className={`${common.entryButton} ${styles.poolButton}`}
                                        draggable
                                        title={
                                            previous
                                                ? `Drag or double-click to replace ${previous.name}`
                                                : "Drag to a slot or double-click to add"
                                        }
                                        onDragStart={(event) => actions.drag(event, choice)}
                                        onDoubleClick={() => actions.add(choice)}
                                        onClick={(event) => {
                                            if (event.detail === 0) actions.add(choice);
                                        }}
                                    >
                                        {label}
                                    </button>
                                ) : (
                                    <div
                                        className={`${common.entryButton} ${styles.poolButton}`}
                                        title={previous ? "Player already in setup" : undefined}
                                    >
                                        {label}
                                    </div>
                                )}
                                {absence?.note && <small className={styles.absenceNote}>{absence.note}</small>}
                            </li>
                        );
                    })}
                </ul>
            ) : (
                <p>No characters match these filters.</p>
            )}
        </>
    );
}
