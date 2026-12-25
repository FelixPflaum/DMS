import { specsById } from "@/shared/planner";
import type { PoolConnection } from "mysql2/promise";
import type { AttendanceEntry, RaidPlayer, RaidCharacter } from "@/shared/planner";
import { addAuditEntry } from "@/server/database/tableFunctions/audit";
import { classData } from "@/shared/wow";
import type { RequestAuth } from "../../auth";

function describeCharacters(characters: RaidCharacter[]): string {
    return characters
        .map(({ main, name, classId, specs }) => {
            const [primary, ...offspecs] = specs.map((id) => specsById.get(id)!.name);
            const extra = offspecs.length ? `, offspecs: ${offspecs.join(", ")}` : "";
            return `${main ? "Main" : "Alt"}: ${name} (${classData[classId].name}, ${primary}${extra})`;
        })
        .join(" | ");
}

export async function auditPlanner(
    conn: PoolConnection,
    user: RequestAuth["user"],
    event: string,
    info: string
): Promise<void> {
    const saved = await addAuditEntry(user.loginId, user.userName, event, info, conn);
    if (!saved) throw new Error("Failed to record planner audit entry.");
}

export async function auditAttendanceChange(
    conn: PoolConnection,
    user: RequestAuth["user"],
    playerName: string,
    previous?: AttendanceEntry,
    current?: AttendanceEntry,
    setupId?: number
): Promise<void> {
    const cell = current ?? previous;
    if (!cell) return;
    const changes: string[] = [];
    const before = previous?.status ?? "none";
    const after = current?.status ?? "none";
    if (before !== after) changes.push(`Status: ${before} -> ${after}`);
    if (
        (previous?.characterId ?? null) !== (current?.characterId ?? null) ||
        (previous?.characterName ?? "") !== (current?.characterName ?? "")
    ) {
        changes.push(`Character: ${previous?.characterName ?? "none"} -> ${current?.characterName ?? "none"}`);
    }
    const oldNote = previous?.note ?? "";
    const newNote = current?.note ?? "";
    if (oldNote !== newNote) changes.push(`Note: ${JSON.stringify(oldNote)} -> ${JSON.stringify(newNote)}`);
    if (!changes.length) return;
    if (setupId) changes.push(`Raid setup #${setupId}`);
    await auditPlanner(
        conn,
        user,
        "Changed attendance",
        `${cell.day} | ${playerName} (#${cell.playerId}) | ${changes.join(" | ")}`
    );
}

export function describePlayer(player: RaidPlayer): string {
    return describeCharacters(player.characters) + (player.discordId ? ` | Discord ID: ${player.discordId}` : "");
}
