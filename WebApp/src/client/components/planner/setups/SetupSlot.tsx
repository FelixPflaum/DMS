import { clearSlot } from "./setupEdits";
import type { RaidCharacter, RaidSlot } from "@/shared/planner";
import { BENCH_START } from "@/shared/planner";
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
    missing: boolean;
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
    missing,
    character,
    editable,
    canEditSlots,
    setSpecTarget,
    drag,
}: Props): JSX.Element {
    const { hover, startDrag, dragOver, drop, saveSlots } = drag;
    const offspecs = character?.specs.filter((id) => id !== slot?.specId) ?? [];
    const canChangeSpec = canEditSlots && offspecs.length > 0;
    const label = slot ? (
        <CharacterLabel
            name={missing ? <s>{slot.name}</s> : slot.name}
            specId={slot.specId}
            offspecs={offspecs}
            owner={slot.mainName}
        />
    ) : (
        <span className={styles.emptySlot}>-</span>
    );
    return (
        <li
            className={absent || missing ? styles.warningSlot : undefined}
            data-drop-target={hover === position ? true : undefined}
            onDragOver={position < BENCH_START ? (event) => dragOver(event, position) : undefined}
            onDrop={position < BENCH_START ? (event) => drop(event, position) : undefined}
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
                        event.preventDefault();
                        if (!canChangeSpec) return;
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
