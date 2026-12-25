import { useEffect, useState } from "react";
import type { RaidSlot, SlotEdit } from "@/shared/planner";
import type { PlannerActions } from "../usePlannerMutations";

import type { PoolChoice, DragSource } from "./types";
import { assignCharacter, moveCharacter } from "./setupEdits";

export type SetupDrag = {
    hover?: number;
    startDrag: (event: React.DragEvent, source: DragSource) => void;
    dragOver: (event: React.DragEvent, position: number | undefined) => void;
    drop: (event: React.DragEvent, position: number | undefined) => void;
    saveSlots: (edits: SlotEdit[]) => void;
    pick: (choice: PoolChoice, position: number | undefined) => void;
};

export function useSetupDrag(
    selectedId: number,
    slotByPosition: ReadonlyMap<number, RaidSlot>,
    canEditSlots: boolean,
    mutate: PlannerActions["mutate"]
): SetupDrag {
    const [drag, setDrag] = useState<DragSource>();
    const [hover, setHover] = useState<number>();
    // Only an actual drop on the page removes a character. Escape also fires dragend.
    useEffect(() => {
        if (!drag) return;
        function endDrag() {
            setDrag(undefined);
            setHover(undefined);
        }
        function outsideDragOver(event: DragEvent) {
            setHover(undefined);
            if (drag && "slot" in drag && canEditSlots) {
                event.preventDefault();
                if (event.dataTransfer) event.dataTransfer.dropEffect = "move";
            }
        }
        function outsideDrop(event: DragEvent) {
            event.preventDefault();
            endDrag();
            if (drag && "slot" in drag && canEditSlots) {
                mutate("/setup/slots", { id: selectedId, edits: [drag.slot] });
            }
        }
        document.addEventListener("dragover", outsideDragOver);
        document.addEventListener("drop", outsideDrop);
        document.addEventListener("dragend", endDrag);
        return () => {
            document.removeEventListener("dragover", outsideDragOver);
            document.removeEventListener("drop", outsideDrop);
            document.removeEventListener("dragend", endDrag);
        };
    }, [drag, canEditSlots, selectedId, mutate]);
    function startDrag(event: React.DragEvent, source: DragSource): void {
        if (!canEditSlots) {
            event.preventDefault();
            return;
        }
        event.dataTransfer.effectAllowed = "move";
        event.dataTransfer.setData("application/x-raid-character", "move");
        setDrag(source);
    }

    function saveSlots(edits: SlotEdit[]): void {
        if (canEditSlots && edits.length) mutate("/setup/slots", { id: selectedId, edits });
    }

    function pick(choice: PoolChoice, position: number | undefined): void {
        if (!canEditSlots || position === undefined) return;

        saveSlots(assignCharacter(slotByPosition, choice, position));
    }

    function dragOver(event: React.DragEvent, position: number | undefined): void {
        if (!drag || !canEditSlots) return;
        event.stopPropagation();
        event.preventDefault();
        event.dataTransfer.dropEffect = position === undefined ? "none" : "move";
        setHover(position);
    }

    function drop(event: React.DragEvent, position: number | undefined): void {
        if (!drag) return;
        event.preventDefault();
        event.stopPropagation();
        setHover(undefined);
        setDrag(undefined);
        if (position === undefined) return;
        if ("character" in drag) {
            pick(drag, position);
        } else {
            saveSlots(moveCharacter(slotByPosition, drag.slot, position));
        }
    }
    return { hover, startDrag, dragOver, drop, saveSlots, pick };
}
