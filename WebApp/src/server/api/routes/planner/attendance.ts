import type express from "express";
import { MAX_NOTE_LENGTH, attendanceStatuses } from "@/shared/planner";
import type { AttendanceStatus } from "@/shared/planner";
import {
    addAttendanceDays,
    deleteAttendanceDay,
    getAttendance,
    PlannerError,
    saveAttendance,
} from "@/server/database/tableFunctions/planner";
import { isInteger, isDay, isText, isCharacterId } from "./validation";
import { auditPlanner, auditAttendanceChange } from "./audit";
import { write } from "./transaction";

export function registerAttendance(plannerRouter: express.Router): void {
    write(plannerRouter, "/day/add", async ({ conn, body: { day, days = [day] }, user }) => {
        if (!Array.isArray(days) || !days.length || !days.every(isDay))
            throw new PlannerError("Select valid attendance dates.");
        const addedDays = await addAttendanceDays(conn, days);
        for (const date of addedDays) await auditPlanner(conn, user, "Added attendance day", date);
        return { changes: addedDays.length === 1 ? { day: addedDays[0] } : { addedDays } };
    });

    write(plannerRouter, "/day/delete", async ({ conn, body: { day }, user }) => {
        if (!isDay(day)) throw new PlannerError("Select a valid attendance date.");
        if (await deleteAttendanceDay(conn, day)) await auditPlanner(conn, user, "Deleted attendance day", day);
        return { changes: { deletedDay: day } };
    });

    write(
        plannerRouter,
        "/attendance/save",
        async ({ conn, body: { day, playerId, status, characterId, note, revision }, nextRevision, user }) => {
            if (
                !isDay(day) ||
                !isInteger(playerId, 1) ||
                !isInteger(revision, 0, Number.MAX_SAFE_INTEGER) ||
                !attendanceStatuses.some((value) => value === status) ||
                !isText(note, MAX_NOTE_LENGTH) ||
                (status === "attended" && !isCharacterId(characterId))
            ) {
                throw new PlannerError("Invalid attendance entry.");
            }
            const { previous, playerName } = await saveAttendance(
                conn,
                {
                    day,
                    playerId,
                    status: status as AttendanceStatus,
                    characterId: status === "attended" ? (characterId as string) : null,
                    note: note.trim(),
                    revision,
                },
                nextRevision
            );
            const attendance = await getAttendance(conn, day, playerId);
            await auditAttendanceChange(conn, user, playerName, previous, attendance[0]);
            return { changes: attendance.length ? { attendance } : { clearedCell: { day, playerId } } };
        }
    );
}
