import type { Request, Response } from "express";
import type { RowDataPacket } from "mysql2/promise";
import { AccPermissions } from "@/shared/permissions";
import type { PlannerUpdate } from "@/shared/planner";
import { queryDb } from "../database/database";
import { getUser } from "../database/tableFunctions/users";
import { RequestAuth } from "./auth";

const viewers = new Set<Response>();

function send(viewer: Response, message: string): void {
    if (viewer.destroyed || viewer.writableEnded || viewer.writableNeedDrain) {
        viewers.delete(viewer);
        viewer.destroy();
        return;
    }
    viewer.write(message);
}

export function publishPlannerUpdate(update: PlannerUpdate): void {
    const message = `id: ${update.revision}\ndata: ${JSON.stringify(update)}\n\n`;
    for (const viewer of viewers) send(viewer, message);
}

export async function subscribePlanner(req: Request, res: Response): Promise<void> {
    res.set({
        "Content-Type": "text/event-stream",
        "Cache-Control": "no-cache, no-transform",
        "X-Accel-Buffering": "no",
    });
    if (res.destroyed) return;
    res.flushHeaders();
    viewers.add(res);
    const heartbeat = setInterval(() => send(res, ": heartbeat\n\n"), 15000);
    // Recheck the original session without extending it on idle connections.
    const authCheck = setInterval(async () => {
        try {
            const { row, isError } = await getUser(req.cookies.loginId);
            if (isError) {
                res.destroy();
                return;
            }
            if (
                !row ||
                row.loginToken !== req.cookies.loginToken ||
                row.validUntil <= Date.now() ||
                !new RequestAuth(false, row).hasPermission(AccPermissions.PLANNER_VIEW)
            ) {
                viewers.delete(res);
                res.end("event: revoked\ndata: {}\n\n");
            }
        } catch {
            res.destroy();
        }
    }, 30000);
    res.once("close", () => {
        viewers.delete(res);
        clearInterval(heartbeat);
        clearInterval(authCheck);
    });
    try {
        // Subscribe first so a commit during the revision read is also delivered.
        const [row] = await queryDb<RowDataPacket[]>("SELECT revision FROM planner_write_lock WHERE id = 1");
        send(res, `event: ready\ndata: ${row.revision}\n\n`);
    } catch {
        res.destroy();
    }
}
