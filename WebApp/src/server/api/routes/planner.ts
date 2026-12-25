import express from "express";
import type { Request, Response } from "express";
import type { PoolConnection } from "mysql2/promise";
import { AccPermissions } from "@/shared/permissions";
import { attendanceStatuses, benchStart, channelKey, maxSlotPosition, raidRoles, roleKey } from "@/shared/planner";
import type { PlannerChannelsResponse, PlannerRolesResponse, PlannerMembersResponse } from "@/shared/planner";
import type { Discordbot } from "@/server/discordBot/Discordbot";
import { SetupPostError } from "@/server/discordBot/setupPosts";
import { getSetting, setSetting } from "@/server/database/tableFunctions/settings";
import type {
    AttendanceEntry,
    AttendanceStatus,
    PlannerResult,
    RaidPlayer,
    RaidCharacter,
    RaidRole,
    SlotEdit,
} from "@/shared/planner";
import { Logger } from "@/server/Logger";
import { getConnection } from "@/server/database/database";
import { addAuditEntry } from "@/server/database/tableFunctions/audit";
import { classData } from "@/shared/wow";
import type { RequestAuth } from "../auth";
import { publishPlannerUpdate, subscribePlanner } from "../plannerEvents";
import {
    addAttendanceDays,
    deleteAttendanceDay,
    deleteRaidPlayer,
    deleteSetup,
    editSetupGroups,
    editSetupSlots,
    getDefaultSetupTime,
    setupTimeSetting,
    getPlannerData,
    getPlayers,
    getSetups,
    getAttendance,
    getRevision,
    PlannerError,
    recordSetupAttendance,
    saveAttendance,
    saveDiscordPost,
    saveRaidPlayer,
    saveSetup,
    unlockSetup,
} from "@/server/database/tableFunctions/planner";
import type { SetupInput } from "@/server/database/tableFunctions/planner";
import { getAuthFromRequest } from "../auth";
import { checkAuth, send400, send500, send500Db, sendApiResponse } from "../util";

export const plannerRouter = express.Router();
const logger = new Logger("API Raid Planner");
const manage = AccPermissions.PLANNER_VIEW | AccPermissions.PLANNER_MANAGE;

function isInteger(value: unknown, min: number, max = 0xffffffff): value is number {
    return typeof value === "number" && Number.isInteger(value) && value >= min && value <= max;
}

function isText(value: unknown, max: number): value is string {
    return typeof value === "string" && Array.from(value).length <= max;
}

function isDay(value: unknown): value is string {
    if (typeof value !== "string" || !/^[1-9]\d{3}-\d{2}-\d{2}$/.test(value)) return false;
    const parsed = new Date(value + "T00:00:00Z");
    return Number.isFinite(parsed.valueOf()) && parsed.toISOString().slice(0, 10) === value;
}

function isRole(value: unknown): value is RaidRole {
    return raidRoles.some((role) => role === value);
}

function isCharacterId(value: unknown): value is string {
    return typeof value === "string" && /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/.test(value);
}

function parseCharacter(value: unknown): RaidCharacter {
    const char = value as Partial<RaidCharacter> | null;
    if (
        !char ||
        (char.id !== "" && !isCharacterId(char.id)) ||
        !isText(char.name, 25) ||
        !char.name.trim() ||
        !isInteger(char.classId, 1, 13) ||
        typeof char.main !== "boolean" ||
        !Array.isArray(char.roles) ||
        !char.roles.length ||
        char.roles.some((role) => !isRole(role)) ||
        new Set(char.roles).size !== char.roles.length
    ) {
        throw new PlannerError("Each character needs a name of up to 25 characters, a class, and at least one role.");
    }
    return { id: char.id, name: char.name.trim(), classId: char.classId, main: char.main, roles: char.roles };
}

function isTime(value: unknown): value is string {
    return typeof value === "string" && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value);
}

function parseSetup(body: Partial<SetupInput>): SetupInput {
    const { title, day, time, groupCount, slots, createAttendanceDay, discordChannel = null } = body;
    if (!isTime(time)) throw new PlannerError("Enter a valid setup time.");
    if (
        discordChannel !== null &&
        (typeof discordChannel !== "string" || !/^[1-9]\d{0,19}:[1-9]\d{0,19}$/.test(discordChannel))
    )
        throw new PlannerError("Invalid Discord channel.");
    if (
        !isText(title, 120) ||
        !title.trim() ||
        !isDay(day) ||
        !isInteger(groupCount, 1, 8) ||
        typeof createAttendanceDay !== "boolean" ||
        !Array.isArray(slots) ||
        slots.length > groupCount * 5 + maxSlotPosition + 1 - benchStart
    ) {
        throw new PlannerError("Enter a title, a valid date, and between one and eight groups.");
    }
    const positions = new Set<number>();
    for (const slot of slots) {
        if (
            !slot ||
            !isInteger(slot.position, 0, maxSlotPosition) ||
            (slot.position >= groupCount * 5 && slot.position < benchStart) ||
            !isCharacterId(slot.characterId) ||
            !isRole(slot.role) ||
            positions.has(slot.position)
        )
            throw new PlannerError("Invalid raid slots.");
        positions.add(slot.position);
    }
    return { title: title.trim(), day, time, groupCount, slots, createAttendanceDay, discordChannel };
}

type Mutation = Omit<PlannerResult, "revision">;
async function transaction(
    res: Response,
    work?: (conn: PoolConnection, revision: number) => Promise<Mutation>
): Promise<void> {
    let conn: PoolConnection | undefined;
    try {
        conn = await getConnection();
        if (!work) await conn.query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ");
        await conn.beginTransaction();
        if (!work) {
            const data = await getPlannerData(conn);
            await conn.commit();
            return sendApiResponse(res, data);
        }
        await conn.query("UPDATE planner_write_lock SET revision = revision + 1 WHERE id = 1");
        const revision = await getRevision(conn);
        const result = await work(conn, revision);
        await conn.commit();
        publishPlannerUpdate({ revision, changes: result.changes });
        sendApiResponse<PlannerResult>(res, { revision, ...result });
    } catch (error) {
        if (conn) {
            try {
                await conn.rollback();
            } catch (rollbackError) {
                logger.logError("Planner rollback failed.", rollbackError);
            }
        }
        if (error instanceof PlannerError) {
            send400(res, error.message);
        } else {
            logger.logError("Planner database operation failed.", error);
            send500Db(res);
        }
    } finally {
        conn?.release();
    }
}

type Body = Record<string, unknown>;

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

function write(
    path: string,
    operation: (
        conn: PoolConnection,
        body: Body,
        revision: number,
        user: RequestAuth["user"],
        req: Request
    ) => Promise<Mutation>,
    admin = false
): void {
    plannerRouter.post(path, async (req: Request, res: Response) => {
        const auth = await getAuthFromRequest(req);
        if (!checkAuth(res, auth, admin ? AccPermissions.ADMIN : manage)) return;
        const body = req.body as Body | undefined;
        if (!body || typeof body !== "object" || Array.isArray(body)) return send400(res, "Invalid planner request.");
        const run = () => transaction(res, (conn, revision) => operation(conn, body, revision, auth.user, req));
        if (path.startsWith("/setup/") && isInteger(body.id, 1)) await serializeSetupWrite(body.id, run);
        else await run();
    });
}

function version(body: Body, allowNew: boolean): { id: number | null; revision: number } {
    if (allowNew && body.id === null) return { id: null, revision: 0 };
    if (!isInteger(body.id, 1) || !isInteger(body.revision, 1)) throw new PlannerError("Invalid record or revision.");
    return { id: body.id, revision: body.revision };
}

plannerRouter.get("/", async (req, res) => {
    const auth = await getAuthFromRequest(req);
    if (checkAuth(res, auth, AccPermissions.PLANNER_VIEW)) await transaction(res);
});

write(
    "/default-time",
    async (conn, { time, previous }, _revision, user) => {
        if (!isTime(time)) throw new PlannerError("Enter a valid default setup time.");
        if (previous !== (await getDefaultSetupTime(conn)))
            throw new PlannerError("Another admin changed the default setup time. Check the new value and try again.");
        if ((await setSetting(setupTimeSetting, time, conn)).isError) throw new Error("Could not save default setup time.");
        await auditPlanner(conn, user, "Changed default raid setup time", `${previous} -> ${time}`);
        return { changes: { defaultSetupTime: time }, notice: "Default setup time saved." };
    },
    true
);

const roleSetting = "planner_roles";
const channelSetting = "planner_channels";

function availableChannels(req: Request) {
    const bot: Discordbot = req.app.locals.discordBot;
    return bot.getPostableChannels();
}

plannerRouter.get("/channels", async (req, res) => {
    const auth = await getAuthFromRequest(req);
    if (!checkAuth(res, auth, AccPermissions.PLANNER_MANAGE)) return;
    const setting = await getSetting(channelSetting);
    if (setting.isError) return send500Db(res);
    const channels = availableChannels(req);
    const allowed = setting.row?.svalue.split(",").filter(Boolean) ?? [];
    const admin = auth.hasPermission(AccPermissions.ADMIN);
    sendApiResponse<PlannerChannelsResponse>(res, {
        channels: channels?.filter((channel) => admin || allowed.includes(channelKey(channel))) ?? [],
        botReady: channels !== null,
        allowed,
    });
});

plannerRouter.get("/roles", async (req, res) => {
    const auth = await getAuthFromRequest(req);
    if (!checkAuth(res, auth, AccPermissions.ADMIN)) return;
    const setting = await getSetting(roleSetting);
    if (setting.isError) return send500Db(res);
    const bot: Discordbot = req.app.locals.discordBot;
    const roles = bot.getServerRoles();
    sendApiResponse<PlannerRolesResponse>(res, {
        roles: roles ?? [],
        allowed: setting.row?.svalue.split(",").filter(Boolean) ?? [],
        botReady: roles !== null,
    });
});

async function loadMembers(req: Request, res: Response) {
    const setting = await getSetting(roleSetting);
    if (setting.isError) return send500Db(res);
    const allowed = setting.row?.svalue ?? "";
    const bot: Discordbot = req.app.locals.discordBot;
    try {
        return { allowed, members: await bot.getAllowedMembers(allowed) };
    } catch (error) {
        logger.logError("Could not load Discord members.", error);
        return send500(res, "Could not load Discord members. Check the bot connection and Server Members Intent.");
    }
}

plannerRouter.get("/members", async (req, res) => {
    const auth = await getAuthFromRequest(req);
    if (!checkAuth(res, auth, AccPermissions.PLANNER_MANAGE)) return;
    const data = await loadMembers(req, res);
    if (data) sendApiResponse<PlannerMembersResponse>(res, { members: data.members });
});

for (const kind of ["channels", "roles"] as const) {
    const key = kind === "channels" ? channelSetting : roleSetting;
    write(
        "/" + kind,
        async (conn, { allowed, previous }, _revision, user, req) => {
            if (
                !Array.isArray(allowed) ||
                !allowed.every((key) => typeof key === "string" && /^[1-9]\d{0,19}:[1-9]\d{0,19}$/.test(key))
            )
                throw new PlannerError("Invalid Discord selection.");
            const setting = await getSetting(key, conn);
            if (setting.isError) throw new Error(`Could not read planner ${kind}.`);
            const current = setting.row?.svalue ?? "";
            if (previous !== undefined && previous !== current)
                throw new PlannerError(`Another admin changed the ${kind}. Refresh and try again.`);
            const bot: Discordbot = req.app.locals.discordBot;
            const available =
                kind === "channels" ? availableChannels(req)?.map(channelKey) : bot.getServerRoles()?.map(roleKey);
            const permitted = new Set([...current.split(","), ...(available ?? [])]);
            if (allowed.some((item) => !permitted.has(item)))
                throw new PlannerError(`Selected Discord ${kind} unavailable. Refresh and try again.`);
            const value = [...new Set(allowed)].join(",");
            if (value.length > 65535) throw new PlannerError(`Too many Discord ${kind}.`);
            if ((await setSetting(key, value, conn)).isError) throw new Error(`Could not save planner ${kind}.`);
            await auditPlanner(conn, user, `Updated planner ${kind}`, `Allowed ${kind}: ${new Set(allowed).size}`);
            return { changes: kind === "channels" ? { channelsChanged: true } : { rolesChanged: true } };
        },
        true
    );
}

plannerRouter.get("/events", async (req, res) => {
    const auth = await getAuthFromRequest(req);
    if (auth?.isDbError) return send500Db(res);
    if (!auth?.validLogin || !auth.hasPermission(AccPermissions.PLANNER_VIEW)) {
        res.set({ "Content-Type": "text/event-stream", "Cache-Control": "no-store" });
        res.end("event: revoked\ndata: {}\n\n");
        return;
    }
    await subscribePlanner(req, res);
});

function describeCharacters(characters: RaidCharacter[]): string {
    return characters
        .map(({ main, name, classId, roles }) => {
            const [primary, ...offspecs] = roles;
            const extra = offspecs.length ? `, offspecs: ${offspecs.join(", ")}` : "";
            return `${main ? "Main" : "Alt"}: ${name} (${classData[classId].name}, ${primary}${extra})`;
        })
        .join(" | ");
}

async function auditPlanner(conn: PoolConnection, user: RequestAuth["user"], event: string, info: string): Promise<void> {
    const saved = await addAuditEntry(user.loginId, user.userName, event, info, conn);
    if (!saved) throw new Error("Failed to record planner audit entry.");
}

async function auditAttendanceChange(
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

plannerRouter.post("/roster/save", async (req, res) => {
    const auth = await getAuthFromRequest(req);
    if (!checkAuth(res, auth, manage)) return;
    const body = req.body as Body;
    if (!body || typeof body !== "object" || Array.isArray(body)) return send400(res, "Invalid roster request.");
    const { discordId } = body;
    // Omitted on unchanged links. Keep Discord requests outside the planner write lock.
    let verifiedRoles: string | undefined;
    if (discordId !== undefined && discordId !== null) {
        if (typeof discordId !== "string" || !/^[1-9]\d{0,19}$/.test(discordId)) return send400(res, "Invalid Discord ID.");
        const data = await loadMembers(req, res);
        if (!data) return;
        if (!data.members.some((member) => member.id === discordId))
            return send400(res, "Select an allowed Discord member. Reload the planner to refresh members.");
        verifiedRoles = data.allowed;
    }
    const user = auth.user;
    await transaction(res, async (conn) => {
        if (verifiedRoles !== undefined) {
            const setting = await getSetting(roleSetting, conn);
            if (setting.isError) throw new Error("Could not read planner roles.");
            if (verifiedRoles !== (setting.row?.svalue ?? ""))
                throw new PlannerError("Discord roles changed. Reload the planner and try again.");
        }
        const { id, revision } = version(body, true);
        if (!Array.isArray(body.characters) || !body.characters.length)
            throw new PlannerError("Add at least one character.");
        const characters = body.characters.map(parseCharacter);
        if (characters.filter((character) => character.main).length !== 1)
            throw new PlannerError("Select exactly one main character.");
        const [previous] = id === null ? [] : await getPlayers(conn, id);
        const playerId = await saveRaidPlayer(
            conn,
            id,
            revision,
            characters,
            discordId === undefined ? (previous?.discordId ?? null) : discordId
        );
        const [player] = await getPlayers(conn, playerId);
        const details = describePlayer(player);
        if (previous) {
            const before = describePlayer(previous);
            await auditPlanner(
                conn,
                user,
                "Edited raid roster player",
                `Roster player #${playerId} | Before: ${before} -> After: ${details}`
            );
        } else {
            await auditPlanner(conn, user, "Added raid roster player", `Roster player #${playerId} | ${details}`);
        }
        return { id: playerId, changes: { player } };
    });
});

function describePlayer(player: RaidPlayer): string {
    return describeCharacters(player.characters) + (player.discordId ? ` | Discord ID: ${player.discordId}` : "");
}

function forExisting(
    path: string,
    operation: (
        conn: PoolConnection,
        id: number,
        revision: number,
        nextRevision: number,
        user: RequestAuth["user"]
    ) => Promise<Mutation>,
    admin = false
): void {
    write(
        path,
        (conn, body, nextRevision, user) => {
            if (!isInteger(body.id, 1) || !isInteger(body.revision, 1))
                throw new PlannerError("Invalid record or revision.");
            return operation(conn, body.id, body.revision, nextRevision, user);
        },
        admin
    );
}

forExisting("/roster/delete", async (conn, id, revision, _nextRevision, user) => {
    const [player] = await getPlayers(conn, id);
    await deleteRaidPlayer(conn, id, revision);
    await auditPlanner(conn, user, "Deleted raid roster player", `Roster player #${id} | ${describePlayer(player)}`);
    return { changes: { deletedPlayer: id } };
});

write("/day/add", async (conn, { day, days = [day] }, _nextRevision, user) => {
    if (!Array.isArray(days) || !days.length || !days.every(isDay)) throw new PlannerError("Select valid attendance dates.");
    const addedDays = await addAttendanceDays(conn, days);
    for (const date of addedDays) await auditPlanner(conn, user, "Added attendance day", date);
    return { changes: addedDays.length === 1 ? { day: addedDays[0] } : { addedDays } };
});

write("/day/delete", async (conn, { day }, _nextRevision, user) => {
    if (!isDay(day)) throw new PlannerError("Select a valid attendance date.");
    if (await deleteAttendanceDay(conn, day)) await auditPlanner(conn, user, "Deleted attendance day", day);
    return { changes: { deletedDay: day } };
});

write("/attendance/save", async (conn, { day, playerId, status, characterId, note, revision }, nextRevision, user) => {
    if (
        !isDay(day) ||
        !isInteger(playerId, 1) ||
        !isInteger(revision, 0, Number.MAX_SAFE_INTEGER) ||
        !attendanceStatuses.some((value) => value === status) ||
        !isText(note, 2000) ||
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
});

write("/setup/groups", async (conn, body) => {
    const { id, previousGroupCount, groupCount, removed } = body;
    if (
        !isInteger(id, 1) ||
        !isInteger(previousGroupCount, 1, 8) ||
        !isInteger(groupCount, 1, 8) ||
        !Array.isArray(removed) ||
        removed.length > Math.max(0, previousGroupCount - groupCount) * 5 ||
        removed.some(
            (slot) =>
                !isInteger(slot?.position, groupCount * 5, previousGroupCount * 5 - 1) ||
                !isCharacterId(slot.characterId) ||
                !isRole(slot.role)
        )
    )
        throw new PlannerError("Invalid raid group change.");
    const setup = await editSetupGroups(conn, id, previousGroupCount, groupCount, removed);
    return { changes: { setup } };
});

write("/setup/slots", async (conn, body) => {
    const { id, edits } = body;
    const validSlot = (slot: SlotEdit["before"]) =>
        slot === null || (isCharacterId(slot?.characterId) && isRole(slot?.role));
    if (
        !isInteger(id, 1) ||
        !Array.isArray(edits) ||
        !isInteger(edits.length, 1, 2) ||
        edits.some(
            (edit) => !isInteger(edit?.position, 0, maxSlotPosition) || !validSlot(edit.before) || !validSlot(edit.after)
        ) ||
        new Set(edits.map((edit) => edit.position)).size !== edits.length
    )
        throw new PlannerError("Invalid raid slot changes.");
    await editSetupSlots(conn, id, edits);
    const [setup] = await getSetups(conn, id);
    return { changes: { setup } };
});

async function checkPostChannel(req: Request, key: string, conn: PoolConnection): Promise<void> {
    const setting = await getSetting(channelSetting, conn);
    if (setting.isError) throw new Error("Could not read planner channels.");
    if (!setting.row?.svalue.split(",").includes(key)) throw new PlannerError("This Discord channel is not allowed.");
    if (!availableChannels(req)?.some((channel) => channelKey(channel) === key))
        throw new PlannerError("The Discord bot cannot post in this channel.");
}

plannerRouter.post("/setup/post", async (req, res) => {
    const auth = await getAuthFromRequest(req);
    if (!checkAuth(res, auth, manage)) return;
    const { id, revision, action } = (req.body ?? {}) as Body;
    if (!isInteger(id, 1) || !isInteger(revision, 1) || (action !== "create" && action !== "update" && action !== "delete"))
        return send400(res, "Invalid Discord post request.");

    await serializeSetupWrite(id, async () => {
        try {
            const conn = await getConnection();
            let setup;
            try {
                [setup] = await getSetups(conn, id);
                if (!setup || setup.revision !== revision)
                    throw new PlannerError("The setup changed. Check the latest version and try again.");
                if (!setup.discordChannel) throw new PlannerError("Select a Discord channel first.");
                if (action !== "delete") await checkPostChannel(req, setup.discordChannel, conn);
            } finally {
                conn.release();
            }
            const bot: Discordbot = req.app.locals.discordBot;
            const postId = await bot.manageSetupPost(setup, action);
            await transaction(res, async (connection) => {
                return {
                    changes: { setup: await saveDiscordPost(connection, setup, postId) },
                    notice:
                        action === "create"
                            ? "Setup posted to Discord."
                            : action === "update"
                              ? "Discord post updated."
                              : "Discord post deleted.",
                };
            });
        } catch (error) {
            if (error instanceof PlannerError || error instanceof SetupPostError) return send400(res, error.message);
            logger.logError("Failed to prepare Discord post.", error);
            send500Db(res);
        }
    });
});

write("/setup/save", async (conn, body, _nextRevision, user, req) => {
    const { id, revision } = version(body, true);
    const input = parseSetup(body);
    if (input.discordChannel && (id === null || (await getSetups(conn, id))[0]?.discordChannel !== input.discordChannel))
        await checkPostChannel(req, input.discordChannel, conn);
    const { setupId, addedDays } = await saveSetup(conn, id, revision, input);
    if (addedDays.length) await auditPlanner(conn, user, "Added attendance day", `${input.day} | Raid setup #${setupId}`);
    const [setup] = await getSetups(conn, setupId);
    return { id: setupId, changes: { setup, day: input.createAttendanceDay ? setup.day : undefined } };
});

forExisting("/setup/delete", async (conn, id, revision, _nextRevision, user) => {
    const { notice, deletedDay } = await deleteSetup(conn, id, revision);
    if (deletedDay) await auditPlanner(conn, user, "Deleted attendance day", `${deletedDay} | Raid setup #${id}`);
    return { notice, changes: { deletedSetup: id, deletedDay } };
});
forExisting("/setup/attend", async (conn, id, revision, nextRevision, user) => {
    const { addedDays, previous, playerNames } = await recordSetupAttendance(conn, id, revision, nextRevision);
    const [setup] = await getSetups(conn, id);
    if (addedDays.length) await auditPlanner(conn, user, "Added attendance day", `${setup.day} | Raid setup #${id}`);
    const attendance = (await getAttendance(conn, setup.day)).filter((entry) => entry.revision === nextRevision);
    const byPlayer = new Map(previous.map((entry) => [entry.playerId, entry]));
    for (const entry of attendance) {
        await auditAttendanceChange(conn, user, playerNames.get(entry.playerId)!, byPlayer.get(entry.playerId), entry, id);
    }
    return { changes: { setup, day: setup.day, attendance } };
});
forExisting(
    "/setup/unlock",
    async (conn, id, revision) => {
        await unlockSetup(conn, id, revision);
        const [setup] = await getSetups(conn, id);
        return { changes: { setup } };
    },
    true
);
