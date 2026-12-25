import { clearSlot } from "./setupEdits";
import type { RaidCharacter, RaidSlot } from "@/shared/planner";
import { benchStart } from "@/shared/planner";
import { CharacterLabel } from "../PlannerControls";
import common from "@/client/styles/planner/planner.module.css";
import styles from "@/client/styles/planner/setups.module.css";

import type { SpecTarget } from "./types";
import type { SetupDrag } from "./useSetupDrag";

type Props = {
    position: number;
    slot?: RaidSlot;
    slotName: string;
    absent: boolean;
    character?: RaidCharacter;
    editable: boolean;
    canEditSlots: boolean;
    setSpecTarget: (target: SpecTarget) => void;
    drag: SetupDrag;
};

export default function SetupSlot({
    position,
    slot,
    slotName,
    absent,
    character,
    editable,
    canEditSlots,
    setSpecTarget,
    drag,
}: Props): JSX.Element {
    const { hover, startDrag, dragOver, drop, saveSlots } = drag;
    const canChangeSpec = canEditSlots && character && character.specs.length > 1;
    const label = slot ? (
        <CharacterLabel
            name={slot.name}
            specId={slot.specId}
            offspecs={slot.specs.filter((id) => id !== slot.specId)}
            owner={slot.mainName}
        />
    ) : (
        <span className={styles.emptySlot}>-</span>
    );
    return (
        <li
            className={absent ? styles.absentSlot : undefined}
            data-drop-target={hover === position ? true : undefined}
            onDragOver={position < benchStart ? (event) => dragOver(event, position) : undefined}
            onDrop={position < benchStart ? (event) => drop(event, position) : undefined}
        >
            {editable && slot ? (
                <button
                    type="button"
                    className={`${common.entryButton} ${styles.slotButton}`}
                    draggable={canEditSlots}
                    title={
                        canChangeSpec
                            ? "Right-click to change spec, drag to move or double-click to remove"
                            : "Drag to move or double-click to remove"
                    }
                    onContextMenu={(event) => {
                        if (!canChangeSpec) return;
                        event.preventDefault();
                        setSpecTarget({ slot, x: event.clientX, y: event.clientY });
                    }}
                    aria-label={slotName + ", " + slot.name}
                    onDragStart={(event) => startDrag(event, { slot: clearSlot(position, slot) })}
                    onDoubleClick={() => saveSlots([clearSlot(position, slot)])}
                    onClick={(event) => {
                        if (event.detail === 0) saveSlots([clearSlot(position, slot)]);
                    }}
                >
                    {label}
                </button>
            ) : (
                <div className={`${common.entryButton} ${styles.slotButton}`} aria-label={slotName}>
                    {label}
                </div>
            )}
        </li>
    );
}
