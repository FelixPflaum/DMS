import type express from "express";
import type { Request, Response } from "express";
import type { PoolConnection } from "mysql2/promise";
import { AccPermissions } from "@/shared/permissions";
import type { PlannerResult, PlannerRequests, PlannerData } from "@/shared/planner";
import { Logger } from "@/server/Logger";
import { getConnection } from "@/server/database/database";
import type { RequestAuth } from "../../auth";
import { publishPlannerUpdate } from "../../plannerEvents";
import { getPlannerData, getRevision, PlannerError } from "@/server/database/tableFunctions/planner";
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
    try {
        const result = await withTransaction(async (conn): Promise<PlannerResult> => {
            await conn.query("UPDATE planner_write_lock SET revision = revision + 1 WHERE id = 1");
            const revision = await getRevision(conn);
            return { revision, ...(await work({ conn, nextRevision: revision })) };
        }, "write");
        publishPlannerUpdate({ revision: result.revision, changes: result.changes });
        sendApiResponse(res, result);
    } catch (error) {
        handleFailure(res, error);
    }
}

export const manage = AccPermissions.PLANNER_VIEW | AccPermissions.PLANNER_MANAGE;
// Keep Discord I/O outside the global planner transaction while serializing changes to this setup.
const setupWrites = new Map<number, Promise<void>>();

export async function serializeSetupWrite(id: number, work: () => Promise<void>): Promise<void> {
    const pending = (setupWrites.get(id) ?? Promise.resolve()).then(work, work);
    setupWrites.set(id, pending);
    try {
        await pending;
    } finally {
        if (setupWrites.get(id) === pending) setupWrites.delete(id);
    }
}

type WriteContext = TransactionContext & { body: Body; user: RequestAuth["user"]; req: Request };
type Operation = (context: WriteContext) => Promise<Mutation>;
type SetupPath = Extract<keyof PlannerRequests, `/setup/${string}`>;
type OtherPath = Exclude<keyof PlannerRequests, SetupPath>;

export function write(
    router: express.Router,
    path: OtherPath,
    operation: Operation,
    access: "manager" | "admin" = "manager"
): void {
    registerWrite(router, path, operation, { access, serialize: false });
}

export function writeSetup(
    router: express.Router,
    path: SetupPath,
    operation: Operation,
    access: "manager" | "admin" = "manager"
): void {
    registerWrite(router, path, operation, { access, serialize: true });
}

function registerWrite(
    router: express.Router,
    path: keyof PlannerRequests,
    operation: Operation,
    { access, serialize }: { access: "admin" | "manager"; serialize: boolean }
): void {
    router.post(path, async (req: Request, res: Response) => {
        const auth = await getAuthFromRequest(req);
        if (!checkAuth(res, auth, access === "admin" ? AccPermissions.ADMIN : manage)) return;
        const body = req.body as Body | undefined;
        if (!body || typeof body !== "object" || Array.isArray(body)) return send400(res, "Invalid planner request.");
        const run = () => writePlannerTransaction(res, (context) => operation({ ...context, body, user: auth.user, req }));
        if (serialize && isInteger(body.id, 1)) await serializeSetupWrite(body.id, run);
        else await run();
    });
}
