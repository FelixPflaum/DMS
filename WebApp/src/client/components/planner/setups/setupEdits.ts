import type { RaidSlot, SlotEdit } from "@/shared/planner";
import { BENCH_START } from "@/shared/planner";

import type { PoolChoice } from "./types";

type Slots = ReadonlyMap<number, RaidSlot>;

export function clearSlot(position: number, slot?: RaidSlot): SlotEdit {
    return { position, before: slot ? { characterId: slot.characterId, specId: slot.specId } : null, after: null };
}

export function assignCharacter(slots: Slots, { character, previous }: PoolChoice, position: number): SlotEdit[] {
    const destination = clearSlot(position, slots.get(position));
    const edits: SlotEdit[] = [{ ...destination, after: { characterId: character.id, specId: character.specs[0] } }];
    if (previous) {
        const before = { characterId: previous.characterId, specId: previous.specId };
        if (previous.position === destination.position) edits[0].before = before;
        else edits.push({ position: previous.position, before, after: null });
    }

    return edits;
}

// Use the original drag source so a concurrent edit there fails the server's before check.
export function moveCharacter(slots: Slots, source: SlotEdit, position: number): SlotEdit[] {
    if (source.position === position || (source.position >= BENCH_START && position >= BENCH_START)) return [];
    const target = clearSlot(position, slots.get(position));
    return [
        { ...source, after: target.before },
        { ...target, after: source.before },
    ];
}

export function changeSpec(slot: RaidSlot, specId: number): SlotEdit {
    const { position, characterId } = slot;
    return { position, before: { characterId, specId: slot.specId }, after: { characterId, specId } };
}
