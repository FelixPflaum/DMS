import type { ClassId } from "./wow";
import type { ApiResponse } from "./types";

export type SetupEvent =
    | { action: "created"; title: string; day: string; time: string; groups: number; channel: string | null }
    | { action: "title" | "day" | "time" | "channel" | "groups"; from: string; to: string }
    | { action: "posted" | "updated" | "deleted" | "unlinked"; channel: string }
    | { action: "added" | "removed"; name: string; classId: ClassId; position: number }
    | { action: "moved"; name: string; classId: ClassId; from: number; to: number }
    | { action: "swapped"; name: string; classId: ClassId; other: string; otherClassId: ClassId; from: number; to: number }
    | { action: "spec"; name: string; classId: ClassId; from: number; to: number }
    | { action: "locked" | "unlocked" };

export type SetupLogEntry = { id: number; timestamp: number; userName: string; event: SetupEvent };
export type SetupLogPage = ApiResponse & { entries: SetupLogEntry[]; hasMore: boolean };
