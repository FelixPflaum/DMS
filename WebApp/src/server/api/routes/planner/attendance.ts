import type express from "express";
import { PlannerError } from "@/server/database/tableFunctions/planner/common";
import { addAttendanceDays, deleteAttendanceDay, saveAttendance } from "@/server/database/tableFunctions/planner/attendance";
import { isDay, parseAttendance } from "./validation";
import { auditPlanner, auditAttendanceChange } from "./audit";
import { write } from "./transaction";

export function registerAttendance(plannerRouter: express.Router): void {
    write(plannerRouter, "/day/add", async ({ conn, body: { days }, user }) => {
        if (!Array.isArray(days) || !days.length || !days.every(isDay))
            throw new PlannerError("Select valid attendance dates.");
        const addedDays = await addAttendanceDays(conn, days);
        for (const date of addedDays) await auditPlanner(conn, user, "Added attendance day", date);
        return { changes: { addedDays } };
    });

    write(plannerRouter, "/day/delete", async ({ conn, body: { day }, user }) => {
        if (!isDay(day)) throw new PlannerError("Select a valid attendance date.");
        if (await deleteAttendanceDay(conn, day)) await auditPlanner(conn, user, "Deleted attendance day", day);
        return { changes: { deletedDay: day } };
    });

    write(plannerRouter, "/attendance/save", async ({ conn, body, nextRevision, user }) => {
        const entry = parseAttendance(body);
        const { previous, saved, playerName } = await saveAttendance(conn, entry, nextRevision);
        await auditAttendanceChange(conn, user, playerName, previous, saved);
        const { day, playerId } = entry;
        return { changes: saved ? { attendance: [saved] } : { clearedCell: { day, playerId } } };
    });
}
