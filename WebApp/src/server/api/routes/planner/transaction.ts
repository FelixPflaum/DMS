import type express from "express";
import type { Request, Response } from "express";
import type { PoolConnection } from "mysql2/promise";
import { AccPermissions } from "@/shared/permissions";
import type { PlannerResult, PlannerRequests, PlannerData } from "@/shared/planner";
import { Logger } from "@/server/Logger";
import { getConnection } from "@/server/database/database";
import type { RequestAuth } from "../../auth";
import { publishPlannerUpdate } from "../../plannerEvents";
import { PlannerError } from "@/server/database/tableFunctions/planner/common";
import { getSetupLog } from "@/server/database/tableFunctions/planner/setupLog";
import { getPlannerData, getRevision } from "@/server/database/tableFunctions/planner";
import { getAuthFromRequest } from "../../auth";
import { checkAuth, send400, send500Db, sendApiResponse } from "../../util";
import { type Body, isInteger } from "./validation";

const logger = new Logger("API Raid Planner");
type Mutation = Omit<PlannerResult, "revision">;

async function withTransaction<T>(work: (conn: PoolConnection) => Promise<T>, mode: "snapshot" | "write"): Promise<T> {
    const conn = await getConnection();
    try {
        if (mode === "snapshot") await conn.query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ");
        await conn.beginTransaction();
        const result = await work(conn);
        await conn.commit();
        return result;
    } catch (error) {
        try {
            await conn.rollback();
        } catch (rollbackError) {
            logger.logError("Planner rollback failed.", rollbackError);
        }
        throw error;
    } finally {
        conn.release();
    }
}

function handleFailure(res: Response, error: unknown): void {
    if (error instanceof PlannerError) return send400(res, error.message);
    logger.logError("Planner database operation failed.", error);
    send500Db(res);
}

export async function readPlannerSnapshot(res: Response): Promise<void> {
    try {
        const data = await withTransaction(getPlannerData, "snapshot");
        sendApiResponse<PlannerData>(res, data);
    } catch (error) {
        handleFailure(res, error);
    }
}

type TransactionContext = { conn: PoolConnection; nextRevision: number };

export async function writePlannerTransaction(
    res: Response,
    work: (context: TransactionContext) => Promise<Mutation>
): Promise<void> {
    const result = await withTransaction(async (conn): Promise<PlannerResult> => {
        await conn.query("UPDATE planner_write_lock SET revision = revision + 1 WHERE id = 1");
        const revision = await getRevision(conn);
        return { revision, ...(await work({ conn, nextRevision: revision })) };
    }, "write");
    publishPlannerUpdate({ revision: result.revision, changes: result.changes });
    sendApiResponse(res, result);
}

const manage = AccPermissions.PLANNER_VIEW | AccPermissions.PLANNER_MANAGE;
export function registerSetupLog(router: express.Router): void {
    router.get("/setup/:id/log", async (req, res) => {
        const auth = await getAuthFromRequest(req);
        if (!checkAuth(res, auth, manage)) return;
        const id = Number(req.params.id);
        const cursor = req.query.before;
        const before = cursor === undefined ? undefined : Number(cursor);
        if (!isInteger(id, 1) || (cursor !== undefined && (typeof cursor !== "string" || !isInteger(before, 1))))
            return send400(res, "Invalid setup log request.");
        res.set("Cache-Control", "no-store");
        try {
            const page = await withTransaction((conn) => getSetupLog(conn, id, before), "snapshot");
            sendApiResponse(res, page);
        } catch (error) {
            handleFailure(res, error);
        }
    });
}

// Keep Discord I/O outside the global planner transaction while serializing changes to this setup.
const setupWrites = new Map<number, Promise<void>>();

async function serializeSetupWrite(id: number, work: () => Promise<void>): Promise<void> {
    const pending = (setupWrites.get(id) ?? Promise.resolve()).then(work, work);
    setupWrites.set(id, pending);
    try {
        await pending;
    } finally {
        if (setupWrites.get(id) === pending) setupWrites.delete(id);
    }
}

type RequestContext = { body: Body; user: RequestAuth["user"]; req: Request };
type Access = "manager" | "admin";

// Discord operations can prepare their data before opening a database transaction.
export function registerMutation(
    router: express.Router,
    path: keyof PlannerRequests,
    handler: (context: RequestContext, res: Response) => Promise<void>,
    access: Access = "manager"
): void {
    router.post(path, async (req, res) => {
        const auth = await getAuthFromRequest(req);
        if (!checkAuth(res, auth, access === "admin" ? AccPermissions.ADMIN : manage)) return;
        const body = req.body as Body | undefined;
        if (!body || typeof body !== "object" || Array.isArray(body)) return send400(res, "Invalid planner request.");
        const run = () => handler({ body, user: auth.user, req }, res);
        try {
            if (path.startsWith("/setup/") && isInteger(body.id, 1)) await serializeSetupWrite(body.id, run);
            else await run();
        } catch (error) {
            handleFailure(res, error);
        }
    });
}

export function write(
    router: express.Router,
    path: keyof PlannerRequests,
    operation: (context: RequestContext & TransactionContext) => Promise<Mutation>,
    access: Access = "manager"
): void {
    registerMutation(
        router,
        path,
        (request, res) => writePlannerTransaction(res, (transaction) => operation({ ...request, ...transaction })),
        access
    );
}
