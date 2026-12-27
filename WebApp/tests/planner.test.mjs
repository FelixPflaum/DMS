import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import ts from "typescript";

const modules = new Map();
async function moduleUrl(path) {
    const url = new URL(path, import.meta.url);
    if (modules.has(url.href)) return modules.get(url.href);
    const source = await readFile(url, "utf8");
    const { outputText } = ts.transpileModule(source, {
        compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext },
    });
    let code = outputText;
    for (const [, specifier] of outputText.matchAll(/from "((?:@\/|\.\/)[^"]+)"/g)) {
        const dependency = specifier.startsWith("@/")
            ? new URL("../src/" + specifier.slice(2) + ".ts", import.meta.url)
            : new URL(specifier + ".ts", url);
        code = code.replace(JSON.stringify(specifier), JSON.stringify(await moduleUrl(dependency)));
    }
    const result = 'data:text/javascript;base64,' + Buffer.from(code).toString("base64");
    modules.set(url.href, result);
    return result;
}

async function loadModule(path) {
    return import(await moduleUrl(path));
}
const { CharacterRole, characterSpecs } = await loadModule("../src/shared/wow.ts");
const { benchPositions, BENCH_START, characterRoles } = await loadModule("../src/shared/planner.ts");
const { parseRoster, parseSetupCreation, parseSetupDetails, parseSlotEdits, parseGroupChange, parseAttendance, parsePost, parseDiscordSelection } =
    await loadModule("../src/server/api/routes/planner/validation.ts");
const { getDefaultSetupTime } = await loadModule("../src/server/database/tableFunctions/planner/index.ts");
const { saveRaidPlayer } = await loadModule("../src/server/database/tableFunctions/planner/roster.ts");
const { addAttendanceDays, saveAttendance } = await loadModule("../src/server/database/tableFunctions/planner/attendance.ts");
const {
    deleteSetup, editSetupGroups, editSetupSlots, fillSetupSlots, recordSetupAttendance, requireSetup, saveDiscordPost, createSetup, updateSetupHeader, unlockSetup,
} = await loadModule("../src/server/database/tableFunctions/planner/setups.ts");
const { indexPlanner, applyPlannerUpdate } = await loadModule("../src/client/data/planner.ts");
const { attendanceRows, sortRows, cellLabel } = await loadModule("../src/client/components/planner/attendance/attendanceRows.ts");
const { setupSheetText } = await loadModule("../src/client/components/planner/setups/setupExport.ts");
const { resolveMember, memberLabel } = await loadModule("../src/client/components/planner/roster/discordMembers.ts");
const { serverRoles, allowedMembers } = await loadModule("../src/server/discordBot/members.ts");
const { postableChannels } = await loadModule("../src/server/discordBot/channels.ts");
const { manageSetupPost, setupEmbed, SetupPostError } = await loadModule("../src/server/discordBot/setupPosts.ts");
const { discordWarning, rosterWarning } = await loadModule("../src/client/components/planner/setups/setupWarnings.ts");
const { syncSetupEmojis } = await loadModule("../src/server/discordBot/setupEmojis.ts");
const { clearSlot, assignCharacter, moveCharacter, changeSpec } =
    await loadModule("../src/client/components/planner/setups/setupEdits.ts");

test("Discord role filters respect server pairs, page once per server and deduplicate accounts", async () => {
    const calls = [];
    function member(id, role) {
        return {
            id,
            displayName: "Member " + id,
            user: { username: "user" + id },
            roles: { cache: [{ id: role }] },
            displayAvatarURL: () => "avatar" + id,
        };
    }
    function guild(id, role, pages) {
        return {
            id,
            name: "Guild " + id,
            available: true,
            iconURL: () => "icon",
            roles: { cache: [{ id: role, name: "Raider" }] },
            members: {
                list: async ({ after }) => {
                    calls.push([id, after]);
                    const page = pages.shift();
                    return { size: page.length, values: () => page.values(), lastKey: () => page.at(-1).id };
                },
            },
        };
    }
    const first = Array.from({ length: 1000 }, (_, i) => member(String(i + 1), "22"));
    first[0] = member("1", "11");
    const client = {
        isReady: () => true,
        guilds: {
            cache: new Map([
                ["1", guild("1", "11", [first, [member("1001", "12")]])],
                ["2", guild("2", "22", [[member("1", "22"), member("1002", "22")]])],
                ["3", guild("3", "33", [])],
            ]),
        },
    };
    assert.deepEqual(serverRoles(client)[0], {
        serverId: "1",
        serverName: "Guild 1",
        serverIcon: "icon",
        roleId: "11",
        roleName: "Raider",
    });
    assert.deepEqual(await allowedMembers(client, ""), []);
    const result = await allowedMembers(client, "1:11,1:12,2:22");
    assert.deepEqual(
        result.map((m) => m.id),
        ["1", "1001", "1002"]
    );
    assert.equal(result[0].avatar, "avatar1");
    assert.deepEqual(calls, [
        ["1", undefined],
        ["1", "1000"],
        ["2", undefined],
    ]);
});

test("Discord input rejects unknown and ambiguous names and resolves autocomplete selections", () => {
    const members = [
        { name: "Rook", username: "one" },
        { name: "Rook", username: "two" },
        { name: "Crow", username: "three" },
    ];
    assert.equal(resolveMember(members, "unknown"), undefined);
    assert.equal(resolveMember(members, "rook"), undefined);
    assert.equal(resolveMember(members, memberLabel(members[1])), members[1]);
    assert.equal(resolveMember(members, " crow "), members[2]);
});

test("Discord destinations require visibility and permission to send in that channel", () => {
    const channel = {
        id: "123456789012345678",
        name: "raids",
        viewable: true,
        isSendable: () => true,
        isVoiceBased: () => false,
        isThread: () => false,
        permissionsFor: () => ({ has: (permission) => ["SendMessages", "EmbedLinks"].includes(permission) }),
    };
    const guild = {
        id: "987654321098765432",
        name: "Guild",
        available: true,
        members: { me: { isCommunicationDisabled: () => false } },
        iconURL: () => "guild-icon",
        channels: {
            cache: [
                channel,
                { ...channel, viewable: false },
                { ...channel, isSendable: () => false },
                { ...channel, isVoiceBased: () => true },
                { ...channel, permissionsFor: () => ({ has: () => false }) },
                { ...channel, permissionsFor: () => ({ has: (permission) => permission === "SendMessages" }) },
                { ...channel, isThread: () => true, sendable: false },
            ],
        },
    };
    const client = { isReady: () => true, guilds: { cache: [guild, { ...guild, available: false }] } };
    assert.deepEqual(postableChannels(client), [
        { serverId: guild.id, serverName: "Guild", serverIcon: "guild-icon", channelId: channel.id, channelName: "raids" },
    ]);
    assert.equal(postableChannels({ isReady: () => false }), null);
});

test("Discord channels and member roles refresh independently", () => {
    const data = indexPlanner({ revision: 1, attendance: [] });
    const unchanged = applyPlannerUpdate(data, { revision: 2, changes: {} });
    assert.equal(unchanged.channelsRevision, 1);
    const changed = applyPlannerUpdate(unchanged, { revision: 3, changes: { channelsChanged: true } });
    assert.equal(changed.channelsRevision, 3);
    assert.equal(changed.rolesRevision, 1);
    const roles = applyPlannerUpdate(changed, { revision: 4, changes: { rolesChanged: true } });
    assert.equal(roles.rolesRevision, 4);
    assert.equal(roles.channelsRevision, 3);
});

test("sheet export keeps groups side by side, preserves empty cells and excludes the bench", () => {
    const text = setupSheetText({
        groupCount: 3,
        slots: [
            { position: BENCH_START, name: "Bench player" },
            { position: 14, name: "Last" },
            { position: 0, name: "First" },
            { position: 6, name: "Second" },
        ],
    });
    assert.equal(text, "First\t\t\n\tSecond\t\n\t\t\n\t\t\n\t\tLast");
});

test("sheet export treats character names as single text cells", () => {
    const text = setupSheetText({ groupCount: 1, slots: [{ position: 0, name: "=1+2\tA\nB" }] });
    assert.equal(text, "'=1+2 A B\n\n\n\n");
});

const setup = {
    id: 1,
    revision: 1,
    title: "Guild raid",
    day: "2026-12-24",
    time: "19:45",
    groupCount: 4,
    locked: 0,
    discordChannel: null,
    discordPostId: null,
    discordPostRevision: null,
};
const slot = {
    setupId: 1,
    position: 0,
    playerId: 2,
    characterId: "character-id",
    name: "Rook",
    classId: 1,
    mainName: null,
    specId: 163,
};

function fixture(options = {}) {
    const calls = [];
    return {
        calls,
        conn: {
            async query(sql, params) {
                calls.push({ sql, params });
                if (sql.includes("FROM planner_days")) return [options.days ?? []];
                return [{ affectedRows: 1 }];
            },
            async execute(sql, params) {
                calls.push({ sql, params });
                if (sql.startsWith("INSERT INTO planner_setups")) return [{ insertId: 42 }];
                if (!sql.startsWith("SELECT")) return [{ affectedRows: 1 }];
                if (sql.includes("FROM planner_slots")) return [options.slots ?? [slot]];
                if (sql.includes("FROM planner_setups WHERE day")) return [options.otherSetup ? [{ id: 3 }] : []];
                if (sql.includes("FROM planner_setups"))
                    return [[{ ...setup, ...options.setup, locked: options.locked ?? 0 }]];
                if (sql.includes("FROM planner_players"))
                    return [options.players ?? (options.rosterDeleted ? [] : [{ id: 2, revision: 1 }])];
                if (sql.includes("JOIN planner_slots")) return [options.rosterDeleted ? [] : [{ playerId: 2, name: "Rook" }]];
                if (sql.includes("JOIN planner_characters m")) {
                    const character = options.characters?.find((row) => row.id === params[0]);
                    if (!character || options.rosterDeleted) return [[]];
                    const main = options.characters.find((row) => row.playerId === character.playerId && row.isMain);
                    return [[{ ...character, mainName: character.isMain ? null : main.name }]];
                }
                if (sql.includes("FROM planner_characters WHERE id = ? AND player_id = ?"))
                    return [options.characters.filter((row) => row.id === params[0] && row.playerId === params[1])];
                if (sql.includes("FROM planner_characters"))
                    return [
                        options.characters ?? [
                            { playerId: 2, name: "Rook", isMain: 1, specs: "163", id: slot.characterId },
                        ],
                    ];
                if (sql.includes("FROM planner_days")) return [[{ day: setup.day }]];
                if (sql.includes("FROM planner_attendance")) return [options.attendance ?? []];
                throw new Error(`Unexpected SQL: ${sql}`);
            },
        },
    };
}

test("filling from a locked setup replaces the bench and expands only to the last occupied group", async () => {
    const target = { ...setup, id: 2, revision: 5, title: "Next raid", groupCount: 1, locked: false, slots: [slot] };
    const raid = { ...slot, position: 10 };
    const bench = { ...slot, position: BENCH_START + 2, playerId: 3, characterId: "deleted" };
    const { conn, calls } = fixture({ locked: 1, slots: [raid, bench] });
    const filled = await fillSetupSlots(conn, target, setup.id, setup.revision);
    assert.deepEqual(filled, {
        ...target,
        revision: 6,
        groupCount: 3,
        slots: [raid, bench].map(({ setupId, ...assignment }) => assignment),
    });
    assert.deepEqual(calls.filter(({ sql }) => !sql.startsWith("SELECT")).map(({ params }) => params), [
        [target.id], [target.id, setup.id], [3, target.id],
    ]);

    const benchOnly = fixture({ slots: [bench] });
    const copied = await fillSetupSlots(benchOnly.conn, target, setup.id, setup.revision);
    assert.equal(copied.groupCount, target.groupCount);
    assert.deepEqual(copied.slots.map(({ position }) => position), [bench.position]);
});

test("filling rejects stale, empty or identical sources before clearing any slots", async () => {
    const target = { ...setup, id: 2, slots: [slot] };
    const { conn, calls } = fixture({ slots: [] });
    await assert.rejects(fillSetupSlots(conn, target, setup.id, 2), /changed/);
    await assert.rejects(fillSetupSlots(conn, target, setup.id, 1), /empty/);
    await assert.rejects(fillSetupSlots(conn, target, target.id, 1), /another setup/);
    assert.ok(calls.every(({ sql }) => sql.startsWith("SELECT")));
});

test("setup requests validate slot edits, removed groups, channels and post actions", () => {
    const assignment = { characterId: "12345678-1234-1234-1234-123456789abc", specId: 163 };
    const edit = { position: 0, before: null, after: assignment };
    const change = { id: 1, previousGroupCount: 2, groupCount: 1, removed: [{ position: 5, ...assignment }] };
    assert.deepEqual(parseGroupChange(change), change);
    assert.throws(() => parseGroupChange({ ...change, removed: [{ position: 4, ...assignment }] }), /group change/);
    assert.deepEqual(parseSlotEdits({ id: 1, edits: [edit] }).edits, [edit]);
    assert.throws(() => parseSlotEdits({ id: 1, edits: [edit, edit] }), /slot changes/);
    assert.throws(() => parseSlotEdits({ id: 1, edits: [{ ...edit, after: undefined }] }), /slot changes/);
    assert.throws(() => parsePost({ id: 1, revision: 1, action: "replace" }), /post request/);
    assert.throws(() => parseSetupDetails({ ...setup, discordChannel: undefined }), /channel/);
    assert.throws(() => parseDiscordSelection({ allowed: [] }), /Discord selection/);
});

test("attendance and roster requests enforce revisions and normalize input", () => {
    const entry = { day: setup.day, playerId: 2, status: "absent", revision: 0, note: "  away  " };
    assert.deepEqual(parseAttendance(entry), { ...entry, note: "away", characterId: null });
    assert.throws(() => parseAttendance({ ...entry, status: "attended" }), /attendance entry/);
    assert.throws(() => parseAttendance({ ...entry, revision: -1 }), /attendance entry/);
    const main = { name: "Rook", id: "", specs: [163], classId: 1, main: true };
    const body = { id: null, revision: 0, characters: [main] };
    assert.equal(parseRoster(body).discordId, undefined);
    assert.throws(() => parseRoster({ ...body, revision: 1 }), /revision/);
    assert.throws(() => parseRoster({ ...body, characters: [main, main] }), /one main/);
    assert.throws(() => parseRoster({ ...body, discordId: 123 }), /Discord ID/);
});

test("omitting the Discord link preserves the previous ID and audit record", async () => {
    const player = { id: 2, revision: 1, discordId: "1234567890123456789" };
    const { conn, calls } = fixture({ players: [player] });
    const main = { name: "Renamed", id: slot.characterId, specs: [163], classId: 1, main: true };
    const { previous } = await saveRaidPlayer(conn, 2, 1, [main]);
    assert.equal(previous.characters[0].name, "Rook");
    assert.deepEqual(calls.find(({ sql }) => sql.startsWith("UPDATE planner_players")).params, [player.discordId, 2]);
});

test("recording a setup returns the locked setup and changed cells with their existing notes", async () => {
    const before = { day: setup.day, playerId: 2, note: "Late", revision: 5, status: "absent" };
    const { conn, calls } = fixture({ days: [{ day: setup.day }], attendance: [before, { ...before, playerId: 3 }] });
    const result = await recordSetupAttendance(conn, setup.id, setup.revision, 7);
    assert.equal(result.setup.locked, true);
    assert.equal(result.setup.revision, 2);
    assert.equal(result.previous.get(2), before);
    assert.deepEqual(result.addedDays, []);
    assert.deepEqual(result.attendance, [
        { ...before, status: "attended", characterId: slot.characterId, characterName: slot.name, revision: 7 },
    ]);
    assert.equal(calls.filter(({ sql }) => sql.includes("FROM planner_attendance")).length, 1);
    assert.ok(!calls.some(({ sql }) => sql.includes("FROM planner_players")));
    await assert.rejects(requireSetup(conn, setup.id, 9), /setup changed/);
    await assert.rejects(recordSetupAttendance(fixture({ rosterDeleted: true }).conn, 1, 1, 7), /deleted/);
});

test("startup sync uses only named spec icons and reuses matching application emojis", async () => {
    const existing = new Map([["0", { id: "0", name: "rp1_old" }]]);
    let nextId = 1;
    const manager = {
        fetch: async () => existing,
        create: async ({ name, attachment }) => {
            const id = String(nextId++);
            existing.set(id, { id, name, attachment });
            return { id, name };
        },
    };
    const icons = await syncSetupEmojis(manager);
    assert.equal(icons.specs.size, characterSpecs.length);
    assert.equal(new Set([...existing.values()].map((item) => item.name)).size, characterSpecs.length + 1);
    for (const { specId } of characterSpecs) {
        const tag = icons.specs.get(specId);
        const emoji = existing.get(tag.split(":")[2].slice(0, -1));
        const image = await readFile(`src/client/public/img/specicons/spec_${specId}.jpg`, "base64");
        assert.equal(emoji.attachment, "data:image/jpeg;base64," + image);
    }
    assert.match(icons.specs.get(41), /^<:Fire:/);
    assert.match(icons.specs.get(361), /^<:Beast_Mastery:/);
    assert.match(icons.specs.get(202), /^<:Holy_Priest:/);
    assert.match(icons.specs.get(382), /^<:Holy_Paladin:/);
    assert.deepEqual(await syncSetupEmojis(manager), icons);
    assert.equal(existing.size, characterSpecs.length + 1);
    existing.delete("1");
    await syncSetupEmojis(manager);
    assert.ok(existing.get("0"));
    assert.ok([...existing.values()].some((e) => e.name === "Fire"));
});

const icons = {
    specs: new Map([
        [163, "<:Protection_Warrior:123>"],
        [161, "<:Arms:124>"],
        [361, "<:Beast_Mastery:125>"],
    ]),
};

test("the setup default starts at 20:00 and live changes leave saved times intact", async () => {
    assert.equal(await getDefaultSetupTime({ execute: async () => [[]] }), "20:00");
    assert.equal(await getDefaultSetupTime({ execute: async () => [[{ svalue: "18:30" }]] }), "18:30");
    const data = indexPlanner({ revision: 1, defaultSetupTime: "20:00", attendance: [], setups: [setup] });
    const updated = applyPlannerUpdate(data, { revision: 2, changes: { defaultSetupTime: "18:30" } });
    assert.equal(updated.defaultSetupTime, "18:30");
    assert.equal(updated.setups[0].time, "19:45");
    const later = { ...setup, id: 2, time: "21:00", title: "Z" };
    const next = applyPlannerUpdate(updated, { revision: 3, changes: { setup: later } });
    assert.deepEqual(
        next.setups.map((item) => item.id),
        [2, 1]
    );
});

test("Discord uses the host's local scheduled time in summer and winter", () => {
    for (const month of [6, 12]) {
        const day = `2026-${String(month).padStart(2, "0")}-24`;
        const embed = setupEmbed({ ...setup, day, slots: [] }, icons);
        assert.equal(embed.description, `<t:${new Date(2026, month - 1, 24, 19, 45).getTime() / 1000}:F>`);
    }
});

test("embed keeps group pairs aligned without a full-width spacer row", () => {
    const { fields } = setupEmbed({ ...setup, slots: [slot] }, icons);
    assert.ok(fields.every((field) => field.inline));
    assert.deepEqual(
        fields.map((f) => f.name),
        ["Group 1", "Group 2", "\u200b", "Group 3", "Group 4", "\u200b"]
    );
});

test("embed preserves slot order and selected spec, breaks group pairs and splits long benches", () => {
    const group = [
        { ...slot, position: 3, name: "Finch", specId: 161 },
        { ...slot, position: 1, classId: 3, name: "Hawk", specId: 361 },
        slot,
    ];
    const bench = Array.from({ length: 35 }, (_, i) => ({ ...slot, position: BENCH_START + i }));
    const { fields } = setupEmbed({ ...setup, groupCount: 3, slots: [...group, ...bench] }, icons);
    assert.deepEqual(
        fields.map((f) => f.name),
        ["Group 1", "Group 2", "\u200b", "Group 3", "\u200b", "\u200b", "Bench:", "Bench:"]
    );
    assert.equal(fields[0].value, "<:Protection_Warrior:123> Rook\n<:Beast_Mastery:125> Hawk\n-\n<:Arms:124> Finch\n-");
    assert.ok(fields.every((f) => f.value.length <= 1024));
    assert.equal(
        fields
            .slice(6)
            .map((f) => f.value)
            .join("\n")
            .split("\n").length,
        35
    );
    assert.throws(
        () =>
            setupEmbed(
                { ...setup, slots: Array.from({ length: 200 }, (_, i) => ({ ...slot, position: BENCH_START + i })) },
                icons
            ),
        /embed limits/
    );
});

test("Discord posts refresh linked player mentions on edits and only allow pings on creation", async () => {
    const calls = [];
    const channel = {
        isSendable: () => true,
        send: async (message) => {
            calls.push(message);
            return { id: "998877665544332211" };
        },
        messages: {
            edit: async (id, message) => calls.push({ id, message }),
            delete: async (id) => calls.push(id),
        },
    };
    const guild = { available: true, channels: { fetch: async (id) => (id === "222" ? channel : null) } };
    const client = { isReady: () => true, guilds: { cache: new Map([["111", guild]]) } };
    const raid = { ...setup, discordChannel: "111:222", slots: [slot, { ...slot, position: BENCH_START, name: "Finch" }] };
    const users = ["123456789012345678", "234567890123456789"];
    const { discordPostId: id } = await manageSetupPost(client, raid, "create", async () => icons, users);
    assert.equal(id, "998877665544332211");
    const [embed] = calls[0].embeds;
    assert.equal(embed.title, "Guild raid");
    assert.equal(embed.description, `<t:${new Date(2026, 11, 24, 19, 45).getTime() / 1000}:F>`);
    assert.deepEqual(embed.fields[0], {
        name: "Group 1",
        value: "<:Protection_Warrior:123> Rook\n-\n-\n-\n-",
        inline: true,
    });
    assert.deepEqual(embed.fields.at(-1), { name: "Bench:", value: "<:Protection_Warrior:123> Finch" });
    assert.equal(calls[0].content, "<@123456789012345678> <@234567890123456789>");
    assert.deepEqual(calls[0].allowedMentions, { parse: [], users });
    const posted = { ...raid, discordPostId: id, title: "@everyone" };
    await assert.rejects(manageSetupPost(client, posted, "create", async () => icons), /already/);
    await assert.rejects(manageSetupPost(client, raid, "update", async () => icons), /no Discord post/);

    const updatedUsers = [users[1], "345678901234567890"];
    const updated = await manageSetupPost(client, posted, "update", async () => icons, updatedUsers);
    assert.equal(updated.discordPostId, id);
    assert.deepEqual(updated.notice, { type: "success", message: "Discord post updated." });
    assert.deepEqual(calls[1], {
        id,
        message: {
            content: "<@234567890123456789> <@345678901234567890>",
            embeds: [{ ...embed, title: "@everyone" }],
            allowedMentions: { parse: [] },
        },
    });
    await manageSetupPost(client, posted, "update", async () => icons, []);
    assert.equal(calls[2].message.content, null);
    assert.equal((await manageSetupPost(client, posted, "delete")).discordPostId, null);
    assert.equal(calls[3], id);
    channel.messages.delete = async () => {
        throw Object.assign(new Error(), { code: 10008 });
    };
    assert.equal((await manageSetupPost(client, posted, "delete")).discordPostId, null);
    channel.messages.delete = async () => {
        throw new Error();
    };
    await assert.rejects(manageSetupPost(client, posted, "delete"), /Discord could not/);
});

test("missing Discord destinations and messages clear the correct saved fields", async () => {
    const fail = (code) => async () => {
        throw Object.assign(new Error(), { code });
    };
    const channel = {
        isSendable: () => true,
        send: fail(10003),
        messages: { edit: fail(10008), delete: fail(50001) },
    };
    const guild = { available: true, channels: { fetch: async () => channel } };
    const guilds = new Map([["111", guild]]);
    const client = { isReady: () => true, guilds: { cache: guilds } };
    const raid = { ...setup, discordChannel: "111:222", slots: [] };
    const posted = { ...raid, discordPostId: "333", discordPostRevision: 1 };
    async function run(current, action, expectedChannel, noticeType = "warning") {
        const result = await manageSetupPost(client, current, action, async () => icons);
        assert.equal(result.notice.type, noticeType);
        const { conn, calls } = fixture();
        const saved = await saveDiscordPost(conn, current, result);
        assert.deepEqual(calls[0].params, [expectedChannel, null, null, 2, setup.id, 1]);
        assert.equal(saved.discordChannel, expectedChannel);
        assert.equal(saved.discordPostId, null);
        assert.equal(saved.discordPostRevision, null);
    }
    await run(raid, "create", null);
    await run(posted, "update", raid.discordChannel);
    await run(posted, "delete", raid.discordChannel);
    guild.channels.fetch = fail(10003);
    await run(posted, "delete", raid.discordChannel, "info");
    await run(posted, "update", null);
    guilds.clear();
    await run(raid, "create", null);
    await run(posted, "delete", raid.discordChannel, "info");
});

test("temporary Discord failures and rejected posting permissions leave links intact", async () => {
    const guild = { available: false, channels: { fetch: async () => ({ isSendable: () => true }) } };
    const client = { isReady: () => true, guilds: { cache: new Map([["111", guild]]) } };
    const posted = { ...setup, discordChannel: "111:222", discordPostId: "333", slots: [] };
    await assert.rejects(manageSetupPost(client, posted, "delete"), /temporarily/);
    guild.available = true;
    const denied = async () => {
        throw new SetupPostError("This Discord channel is not allowed.");
    };
    await assert.rejects(manageSetupPost(client, posted, "update", denied), /not allowed/);
    await assert.rejects(manageSetupPost(client, { ...posted, discordPostId: null }, "create", denied), /not allowed/);
    client.isReady = () => false;
    await assert.rejects(manageSetupPost(client, posted, "delete"), /offline/);
});

test("Discord posts track the committed setup revision until edited, refreshed or removed", async () => {
    const { conn, calls } = fixture({ slots: [] });
    const link = { discordChannel: "111:222", discordPostId: "333" };
    const posted = await saveDiscordPost(conn, { ...setup, slots: [] }, link);
    assert.deepEqual(calls[0].params, ["111:222", "333", 2, 2, setup.id, 1]);
    assert.equal(posted.discordPostRevision, posted.revision);
    const { setup: edited } = await editSetupGroups(fixture({ setup: posted, slots: [] }).conn, setup.id, 4, 5, []);
    assert.equal(edited.discordPostRevision, 2);
    assert.equal(edited.revision, 3);
    const updated = await saveDiscordPost(conn, edited, link);
    assert.equal(updated.discordPostRevision, 4);
    const deleted = await saveDiscordPost(conn, updated, { ...link, discordPostId: null });
    assert.equal(deleted.discordPostRevision, null);
    assert.equal(deleted.discordPostId, null);
    assert.deepEqual(calls.at(-1).params, ["111:222", null, null, 5, setup.id, 4]);
});

test("creation accepts only setup details, group count and the attendance option", async () => {
    const details = { title: "Guild raid", day: setup.day, time: "19:45", discordChannel: "111:222" };
    const input = { ...details, groupCount: 4, createAttendanceDay: true };
    assert.deepEqual(parseSetupDetails({ ...input, slots: [slot], revision: 99 }), details);
    assert.deepEqual(parseSetupCreation({ ...input, slots: [slot], title: " Guild raid " }), input);
    assert.throws(() => parseSetupCreation({ ...input, groupCount: 9 }), /group count/);
    assert.throws(() => parseSetupCreation(details), /group count/);
    assert.throws(() => parseSetupDetails({ ...details, day: "2026-02-30" }), /date/);
    assert.throws(() => parseSetupDetails({ ...details, time: "24:00" }), /time/);
    for (const createAttendanceDay of [true, false]) {
        const { conn, calls } = fixture();
        const result = await createSetup(conn, { ...input, createAttendanceDay });
        assert.deepEqual(result.setup, { ...setup, ...details, id: 42, slots: [], locked: false });
        assert.deepEqual(result.addedDays, createAttendanceDay ? [setup.day] : []);
        assert.deepEqual(calls[0].params, ["Guild raid", setup.day, "19:45", 4, "111:222"]);
        assert.ok(!calls.some(({ sql }) => sql.includes("planner_slots")));
        if (!createAttendanceDay) assert.equal(calls.length, 1);
    }
});

test("header edits preserve linked Discord posts and cannot orphan them", async () => {
    const { conn, calls } = fixture({ setup: { discordChannel: "111:222", discordPostId: "333", discordPostRevision: 1 } });
    await assert.rejects(deleteSetup(conn, 1, 1), /Delete the Discord post/);
    const current = await requireSetup(conn, 1, 1);
    await assert.rejects(updateSetupHeader(conn, current, setup), /Delete the Discord post/);
    const updated = await updateSetupHeader(conn, current, { ...current, time: "00:00" });
    assert.equal(updated.time, "00:00");
    assert.equal(updated.discordPostId, "333");
    assert.equal(updated.discordPostRevision, 1);
    assert.equal(updated.revision, 2);
    const update = calls.find(({ sql }) => sql.startsWith("UPDATE planner_setups"));
    assert.deepEqual(update.params, [setup.title, setup.day, "00:00", "111:222", 1]);
    assert.doesNotMatch(update.sql, /discord_post_id|group_count/);
});

test("roster names are unique across mains and alts on create and edit, ignoring case", async () => {
    const { conn, calls } = fixture({
        players: [
            { id: 2, revision: 1 },
            { id: 3, revision: 1 },
        ],
        characters: [
            { id: "main", playerId: 2, name: "Rook", classId: 1, specs: "163", isMain: 1 },
            { id: "alt", playerId: 2, name: "Finch", classId: 3, specs: "361", isMain: 0 },
            { id: "other", playerId: 3, name: "Crow", classId: 1, specs: "163", isMain: 1 },
        ],
    });
    const main = { id: "", name: "FINCH", classId: 1, specs: [163], main: true };
    const other = { ...main, id: "other", name: "Crow" };
    await assert.rejects(saveRaidPlayer(conn, null, 0, [main]), /already in the roster/);
    await assert.rejects(saveRaidPlayer(conn, 3, 1, [{ ...other, name: "rook" }]), /already in the roster/);
    await assert.rejects(
        saveRaidPlayer(conn, 3, 1, [other, { ...main, name: "crow", main: false }]),
        /already in the roster/
    );
    assert.ok(calls.every(({ sql }) => sql.startsWith("SELECT")));
    const { playerId, previous } = await saveRaidPlayer(conn, 3, 1, [other]);
    assert.equal(playerId, 3);
    assert.deepEqual(previous.characters, [other]);
});

test("roster edits store Discord IDs as strings and support unlinking", async () => {
    for (const discordId of ["1234567890123456789", null]) {
        const { conn, calls } = fixture();
        await saveRaidPlayer(
            conn,
            2,
            1,
            [{ id: slot.characterId, name: "Rook", classId: 1, specs: [163], main: true }],
            discordId
        );
        const update = calls.find(({ sql }) => sql.startsWith("UPDATE planner_players"));
        assert.match(update.sql, /discord_id = \?/);
        assert.deepEqual(update.params, [discordId, 2]);
    }
});

test("editing attendance notes preserves the recorded name after a character rename or removal", async () => {
    const entry = { day: setup.day, playerId: 2, status: "attended", characterId: "old", revision: 5 };
    const main = { id: "main", playerId: 2, name: "Rook", isMain: 1 };
    const renamed = { id: "old", playerId: 2, name: "Newname", isMain: 0 };
    for (const characters of [[main, renamed], [main]]) {
        const { conn, calls } = fixture({ characters, attendance: [{ ...entry, characterName: "Oldname" }] });
        const { saved } = await saveAttendance(conn, { ...entry, note: "Updated" }, 6);
        assert.deepEqual(saved, { ...entry, note: "Updated", characterName: "Oldname", revision: 6 });
        const write = calls.find(({ sql }) => sql.startsWith("INSERT INTO planner_attendance"));
        assert.deepEqual(write.params.slice(7), ["attended", "old", "Oldname", "Updated", 6]);
    }
});

test("switching attendance characters validates ownership and records the new name", async () => {
    const entry = { day: setup.day, playerId: 2, status: "attended", characterId: "old", revision: 5 };
    const { conn, calls } = fixture({
        characters: [{ id: "main", playerId: 2, name: "Rook", isMain: 1 }],
        attendance: [{ ...entry, characterName: "Oldname" }],
    });
    await assert.rejects(saveAttendance(conn, { ...entry, characterId: "unknown", note: "" }, 6), /belonging/);
    await saveAttendance(conn, { ...entry, characterId: "main", note: "" }, 6);
    const write = calls.find(({ sql }) => sql.startsWith("INSERT INTO planner_attendance"));
    assert.deepEqual(write.params.slice(7), ["attended", "main", "Rook", "", 6]);
});

test("stale attendance edits cannot overwrite or clear a newer cell", async () => {
    const { conn, calls } = fixture();
    for (const status of ["absent", "none"]) {
        await assert.rejects(
            saveAttendance(conn, { day: setup.day, playerId: 2, status, note: "", revision: 5 }, 7),
            /entry changed/
        );
    }
    assert.ok(calls.every(({ sql }) => sql.startsWith("SELECT")));
});

test("only newly inserted attendance dates are returned for auditing", async () => {
    const { conn, calls } = fixture({ days: [{ day: setup.day }] });
    const added = await addAttendanceDays(conn, [setup.day, "2026-12-25", "2026-12-25"]);
    assert.deepEqual(added, ["2026-12-25"]);
    assert.deepEqual(await addAttendanceDays(conn, [setup.day]), []);
    assert.equal(calls.filter(({ sql }) => sql.startsWith("INSERT")).length, 1);
});

test("adding several attendance days keeps existing entries and sorts unique dates newest first", () => {
    const entry = { day: setup.day, playerId: 2, status: "absent", revision: 1 };
    const data = indexPlanner({ revision: 1, players: [], days: [setup.day], attendance: [entry], setups: [] });
    const next = applyPlannerUpdate(data, {
        revision: 2,
        changes: { addedDays: ["2026-12-20", setup.day, "2026-12-28", "2026-12-20"] },
    });
    assert.deepEqual(next.days, ["2026-12-28", setup.day, "2026-12-20"]);
    assert.equal(next.attendance.get(setup.day).get(2), entry);
});

test("attendance rows count bench as present, ignore notes-only cells and sort without changing source order", () => {
    const players = ["Rook", "Finch"].map((name, id) => ({ id, characters: [{ name, classId: 1, main: true }] }));
    const entries = [
        { day: "2026-12-01", status: "attended", characterName: "Alt" },
        { day: "2026-12-02", status: "absent" },
        { day: "2026-12-03", status: "benched" },
        { day: "2026-12-04", status: "none", note: "Maybe" },
    ];
    const records = attendanceRows(players, new Map([[0, new Map(entries.map(entry => [entry.day, entry]))]]));
    const { percent, total, present, benched } = records[0];
    assert.deepEqual({ percent, total, present, benched }, { percent: 66.7, total: 3, present: 2, benched: 1 });
    assert.equal(records[1].percent, 0);
    assert.equal(cellLabel(entries[0]), "Alt");
    assert.equal(sortRows(records, { column: "Player", descending: false })[0].name, "Finch");
    assert.equal(sortRows(records, { column: "Attendance", descending: true })[0].name, "Rook");
    assert.equal(records[0].name, "Rook");
});

test("live attendance edits replace only affected rows and keep both indexes consistent", () => {
    const days = ["2027-01-02", "2027-01-01"];
    const first = { day: days[0], playerId: 1, status: "attended" };
    const second = { day: days[0], playerId: 2, status: "benched" };
    const older = { ...first, day: days[1] };
    const data = indexPlanner({ revision: 1, days, attendance: [first, second, older] });
    const unrelated = applyPlannerUpdate(data, { revision: 2, changes: { channelsChanged: true } });
    assert.equal(unrelated.attendanceByPlayer, data.attendanceByPlayer);
    const changed = { ...first, note: "Late" };
    const next = applyPlannerUpdate(unrelated, {
        revision: 3,
        changes: { attendance: [changed] },
    });
    assert.equal(next.days, days);
    assert.equal(next.attendanceByPlayer.get(2), data.attendanceByPlayer.get(2));
    assert.equal(next.attendance.get(days[1]), data.attendance.get(days[1]));
    assert.equal(data.attendanceByPlayer.get(1).get(days[0]), first);
    assert.equal(next.attendanceByPlayer.get(1).get(days[0]), changed);
    assert.equal(next.attendance.get(days[0]).get(1), changed);
    const cleared = applyPlannerUpdate(next, {
        revision: 4,
        changes: { clearedCell: { day: days[0], playerId: 1 } },
    });
    assert.equal(cleared.attendanceByPlayer.get(1).has(days[0]), false);
    assert.equal(cleared.attendance.get(days[0]).has(1), false);
    assert.equal(cleared.attendanceByPlayer.get(1).get(days[1]), older);
    assert.equal(cleared.attendanceByPlayer.get(2), data.attendanceByPlayer.get(2));
    assert.equal(next.attendanceByPlayer.get(1).get(days[0]), changed);
});

test("live batches apply once, detect gaps and preserve setup history across cascades", () => {
    const data = indexPlanner({ revision: 1, players: [{ id: 2 }], days: [], attendance: [], setups: [setup] });
    const entry = { day: setup.day, playerId: 2, status: "attended", revision: 2 };
    const update = { revision: 2, changes: { addedDays: [setup.day], attendance: [entry], setup: { ...setup, locked: true } } };
    const next = applyPlannerUpdate(data, update);
    assert.equal(next.attendance.get(setup.day).get(2), entry);
    assert.equal(next.setups[0].locked, true);
    assert.equal(data.attendance.size, 0);
    assert.equal(applyPlannerUpdate(next, update), next);
    assert.equal(applyPlannerUpdate(next, { ...update, revision: 4 }), undefined);
    const removed = applyPlannerUpdate(next, { revision: 3, changes: { deletedPlayer: 2 } });
    assert.equal(removed.attendance.get(setup.day).size, 0);
    assert.equal(removed.attendanceByPlayer.has(2), false);
    assert.equal(removed.players.length, 0);
    assert.equal(next.attendance.get(setup.day).size, 1);
    const noDay = applyPlannerUpdate(next, { revision: 3, changes: { deletedDay: setup.day } });
    assert.equal(noDay.days.length, 0);
    assert.equal(noDay.attendance.size, 0);
    assert.equal(noDay.attendanceByPlayer.get(2).has(setup.day), false);
    assert.equal(next.attendanceByPlayer.get(2).get(setup.day), entry);
    assert.equal(noDay.setups[0].locked, true);
});

test("live group changes retain concurrent assignments and remove only confirmed slots", async () => {
    const last = { ...slot, position: 19, characterId: "last", playerId: 3 };
    const { conn, calls } = fixture({ slots: [slot, last] });
    const viewer = indexPlanner({
        revision: 10,
        players: [],
        days: [],
        attendance: [],
        setups: [{ ...setup, slots: [last] }],
    });
    const { setup: updated } = await editSetupGroups(conn, setup.id, 4, 3, [last]);
    const next = applyPlannerUpdate(viewer, { revision: 11, changes: { setup: updated } });
    assert.equal(next.setups[0].groupCount, 3);
    assert.equal(next.setups[0].revision, 2);
    assert.deepEqual(
        next.setups[0].slots.map((item) => item.characterId),
        [slot.characterId]
    );
    assert.deepEqual(calls.find(({ sql }) => sql.startsWith("DELETE")).params, [setup.id, 15, BENCH_START]);
    const { setup: expanded } = await editSetupGroups(fixture().conn, setup.id, 4, 8, []);
    assert.equal(applyPlannerUpdate(viewer, { revision: 11, changes: { setup: expanded } }).setups[0].groupCount, 8);
});

test("group changes reject conflicting counts, new assignments in removed groups and locked setups", async () => {
    const { conn, calls } = fixture({ slots: [{ ...slot, position: 19 }] });
    await assert.rejects(editSetupGroups(conn, setup.id, 5, 6, []), /groups changed/);
    await assert.rejects(editSetupGroups(conn, setup.id, 4, 3, []), /groups changed/);
    await assert.rejects(editSetupGroups(fixture({ locked: 1 }).conn, setup.id, 4, 5, []), /locked/);
    assert.ok(calls.every(({ sql }) => sql.startsWith("SELECT")));
});

test("assigning a character leaves another editor's slot untouched", async () => {
    const { conn, calls } = fixture({
        players: [{ id: 3 }],
        characters: [{ id: "new", name: "Oak", playerId: 3, isMain: 1, specs: "201", classId: 5 }],
    });
    const { setup: updated } = await editSetupSlots(conn, setup.id, [{ position: 1, before: null, after: { characterId: "new", specId: 201 } }]);
    assert.deepEqual(updated.slots.map(({ name }) => name), ["Rook", "Oak"]);
    assert.ok(!calls.some(({ sql }) => sql.includes("FROM planner_players")));
    assert.ok(!calls.some(({ sql }) => sql.startsWith("DELETE")));
    const inserts = calls.filter(({ sql }) => sql.startsWith("INSERT INTO planner_slots"));
    assert.deepEqual(
        inserts.map(({ params }) => params.slice(0, 4)),
        [[1, 1, 3, "new"]]
    );
});

test("replacing a main with an alt on the bench clears the old slot in the same edit", async () => {
    const { conn, calls } = fixture({
        characters: [
            { id: slot.characterId, playerId: 2, name: "Rook", classId: 1, specs: "163", isMain: 1 },
            { id: "alt", playerId: 2, name: "Finch", classId: 3, specs: "361", isMain: 0 },
        ],
    });
    await editSetupSlots(conn, setup.id, [
        { position: BENCH_START, before: null, after: { characterId: "alt", specId: 361 } },
        { position: 0, before: slot, after: null },
    ]);
    assert.deepEqual(calls.find(({ sql }) => sql.startsWith("DELETE FROM planner_slots")).params, [1, [0]]);
    const inserts = calls.filter(({ sql }) => sql.startsWith("INSERT INTO planner_slots"));
    assert.deepEqual(
        inserts.map(({ params }) => params.slice(1, 5)),
        [[BENCH_START, 2, "alt", "Finch"]]
    );
    assert.equal(inserts[0].params[6], "Rook");
});

test("character input requires distinct spec IDs belonging to the selected class", async () => {
    const character = { id: "", name: "Rook", classId: 1, main: true };
    const parse = (specs) => parseRoster({ id: null, revision: 0, characters: [{ ...character, specs }] }).characters[0];
    for (const specs of [undefined, [], [163, 163], [163, 201], [999], ["163"]]) {
        assert.throws(() => parse(specs), /main spec/);
    }
    for (const specs of [[163], [164, 161, 163]]) {
        assert.deepEqual(parse(specs), { ...character, specs });
    }
});

const { updateDatabase } = await loadModule("../src/server/database/updateSql.ts");
const { assignmentEvents, headerEvents, postEvents } = await loadModule("../src/server/api/routes/planner/setupLog.ts");
const { logPosition, logTimestamp } = await loadModule("../src/client/components/planner/setups/setupLogFormatting.ts");
const { logSetupChanges, getSetupLog } = await loadModule("../src/server/database/tableFunctions/planner/setupLog.ts");

test("upgrading version 8 adds only setup history with cascading deletion", async () => {
    const { conn, writes } = migrationFixture(8);
    assert.deepEqual(await updateDatabase(conn), {
        wasUpdated: true, oldVersion: 8, newVersion: 9, refreshProfessionData: false,
    });
    assert.equal(writes.length, 2);
    assert.match(writes[0].sql, /CREATE TABLE IF NOT EXISTS planner_setup_log/);
    assert.match(writes[0].sql, /REFERENCES planner_setups\(id\) ON DELETE CASCADE/);
    assert.deepEqual(writes[1].values, [9]);
});

test("header edits produce separate entries and use historical channel labels", () => {
    const old = { title: "Raid", day: "2027-11-12", time: "19:00", discordChannel: null };
    const next = { title: "Farm", day: "2027-11-13", time: "20:00", discordChannel: "1:2" };
    const label = () => "#raids";
    assert.deepEqual(headerEvents(old, old, label), []);
    assert.deepEqual(headerEvents(old, next, label), [
        { action: "title", from: "Raid", to: "Farm" },
        { action: "day", from: old.day, to: next.day },
        { action: "time", from: old.time, to: next.time },
        { action: "channel", from: "none", to: "#raids" },
    ]);
    assert.equal(logTimestamp(new Date(2027, 10, 15, 9, 8, 7).getTime()), "Mo. 15.11.2027 09:08:07");
});

test("Discord log distinguishes successful actions from clearing stale references", () => {
    const posted = { discordChannel: "1:2", discordPostId: "123" };
    const cleared = { ...posted, discordPostId: null };
    const label = () => "#raids";
    for (const [action, expected] of [["create", "posted"], ["update", "updated"], ["delete", "deleted"]]) {
        assert.deepEqual(postEvents(action === "create" ? cleared : posted, action === "delete" ? cleared : posted,
            action, { type: "success" }, label), [{ action: expected, channel: "#raids" }]);
    }
    assert.deepEqual(postEvents(posted, cleared, "delete", { type: "info" }, label),
        [{ action: "unlinked", channel: "#raids" }]);
    assert.deepEqual(postEvents(posted, { ...cleared, discordChannel: null }, "update", { type: "warning" }, label)
        .map(event => event.action), ["channel", "unlinked"]);
});

test("setup log tracks assignments by character across groups, bench, swaps and replacements", () => {
    const a = { characterId: "1", name: "One", classId: 1, position: 8, specId: 161 };
    const b = { characterId: "2", name: "Two", classId: 5, position: 10, specId: 201 };
    const old = { groupCount: 3, slots: [a, b] };
    const changes = (slots, groupCount = 3) => assignmentEvents(old, { groupCount, slots });
    assert.deepEqual(changes([b, a]), []);
    assert.deepEqual(changes([{ ...b, position: 8 }, { ...a, position: 10 }]), [
        { action: "swapped", name: "One", classId: 1, other: "Two", otherClassId: 5, from: 8, to: 10 },
    ]);
    assert.deepEqual(changes([{ ...a, position: BENCH_START + 1 }, b]), [
        { action: "moved", name: "One", classId: 1, from: 8, to: BENCH_START + 1 },
    ]);
    assert.equal(logPosition(8), "group 2 position 4");
    assert.equal(logPosition(BENCH_START + 1), "bench position 2");
    assert.deepEqual(changes([a], 2).map(event => event.action), ["groups", "removed"]);
    assert.deepEqual(changes([a, { ...b, characterId: "3" }]), [
        { action: "removed", name: "Two", classId: 5, position: 10 },
        { action: "added", name: "Two", classId: 5, position: 10 },
    ]);
    assert.deepEqual(changes([{ ...a, specId: 163 }, b]), [{ action: "spec", classId: 1, name: "One", from: 161, to: 163 }]);
});

test("log batches attribute all events to the manager and propagate transaction failures", async () => {
    const user = { loginId: "123", userName: "Manager" };
    const events = [{ action: "added", name: "One", classId: 1, position: 0 }, { action: "locked" }];
    const writes = [];
    const conn = { query: async (sql, [values]) => writes.push(values) };
    await logSetupChanges(conn, 4, user, []);
    await logSetupChanges(conn, 4, user, events);
    assert.equal(writes.length, 1);
    const timestamp = writes[0][0][1];
    assert.ok(Number.isInteger(timestamp));
    assert.deepEqual(writes[0], events.map(event => [4, timestamp, "123", "Manager", JSON.stringify(event)]));
    await assert.rejects(logSetupChanges({ query: async () => { throw Error("insert failed"); } }, 4, user, events), /insert failed/);
});

test("setup history pages by descending ID within the requested setup", async () => {
    const records = Array.from({ length: 101 }, (_, index) => ({ id: 101 - index, event: '{"action":"locked"}' }));
    const conn = { execute: async (sql, params) => {
        assert.match(sql, /WHERE setup_id = \?/);
        assert.match(sql, /ORDER BY id DESC LIMIT 101/);
        if (params.length === 1) {
            assert.deepEqual(params, [4]);
            return [records];
        }
        assert.match(sql, /AND id < \?/);
        assert.deepEqual(params, [4, 2]);
        return [records.slice(100)];
    }};
    const page = await getSetupLog(conn, 4);
    assert.equal(page.entries.length, 100);
    assert.equal(page.hasMore, true);
    assert.deepEqual(await getSetupLog(conn, 4, page.entries.at(-1).id), {
        entries: [{ id: 1, event: { action: "locked" } }], hasMore: false,
    });
});

function migrationFixture(version, { characters = ["roles"], slots = ["roles", "role"], assignments = [] } = {}) {
    const writes = [];
    const conn = {
        async query(sql, values) {
            if (sql.startsWith("SELECT * FROM settings")) return [[{ svalue: String(version) }]];
            if (sql.startsWith("SHOW COLUMNS")) {
                const columns = sql.includes("planner_slots") ? slots : characters;
                return [columns.map((Field) => ({ Field }))];
            }
            if (sql.startsWith("SELECT DISTINCT class_id, roles FROM planner_characters"))
                return [[{ class_id: 1, roles: "dps,tank" }]];
            if (sql.startsWith("SELECT DISTINCT class_id, roles, role FROM planner_slots")) return [assignments];
            writes.push({ sql, values });
        },
    };
    return { conn, writes };
}

test("version 7 upgrades directly to 9, preserving character order and each slot's assigned role", async () => {
    const { conn, writes } = migrationFixture(7, { assignments: [
        { class_id: 5, roles: "heal,dps", role: "dps" },
        { class_id: 5, roles: "heal,dps", role: "heal" },
        { class_id: 11, roles: "tank,dps", role: "dps" },
        { class_id: 11, roles: "tank,dps", role: "tank" },
    ] });
    assert.deepEqual(await updateDatabase(conn), {
        wasUpdated: true, oldVersion: 7, newVersion: 9, refreshProfessionData: false,
    });
    assert.deepEqual(writes.filter(({ sql }) => sql.startsWith("UPDATE")).map(({ values }) => values), [
        ["161,163", 1, "dps,tank"],
        [203, 5, "heal,dps", "dps"],
        [201, 5, "heal,dps", "heal"],
        [281, 11, "tank,dps", "dps"],
        [284, 11, "tank,dps", "tank"],
        [9],
    ]);
    assert.ok(!writes.some(({ sql }) => /assigned_role|planner_slots ADD COLUMN specs/.test(sql)));
    assert.match(writes.at(-3).sql, /spec_id SMALLINT UNSIGNED NOT NULL, DROP COLUMN role, DROP COLUMN roles/);
    assert.match(writes.at(-1).sql, /database_version/);
});

test("invalid legacy slot data stops migration before either table changes", async () => {
    for (const assignment of [
        { class_id: 8, roles: "heal,dps", role: "dps" },
        { class_id: 1, roles: "dps", role: "tank" },
    ]) {
        const { conn, writes } = migrationFixture(7, { assignments: [assignment] });
        await assert.rejects(updateDatabase(conn), /planner_slots/);
        assert.deepEqual(writes, []);
    }
});

test("version 8 migration resumes after partially committed schema changes", async () => {
    const { conn, writes } = migrationFixture(7, {
        characters: ["specs"], slots: ["roles", "role", "spec_id"],
        assignments: [{ class_id: 1, roles: "tank,dps", role: "tank" }],
    });
    await updateDatabase(conn);
    assert.ok(!writes.some(({ sql }) => /ADD COLUMN|planner_characters/.test(sql)));
    assert.deepEqual(writes[0].values, [163, 1, "tank,dps", "tank"]);
    assert.deepEqual(writes.at(-1).values, [9]);
});

test("new planner tables already have the final schema and current or newer databases are untouched", async () => {
    const { conn, writes } = migrationFixture(6, { characters: ["specs"], slots: ["spec_id"] });
    assert.equal((await updateDatabase(conn)).newVersion, 9);
    assert.ok(!writes.some(({ sql }) => sql.startsWith("ALTER")));
    assert.deepEqual(writes.at(-1).values, [9]);
    for (const version of [9, 11]) {
        const current = migrationFixture(version);
        assert.equal((await updateDatabase(current.conn)).wasUpdated, false);
        assert.deepEqual(current.writes, []);
    }
});

test("slot changes persist a same-role offspec and reject stale or unlisted specs", async () => {
    const current = { ...slot, specId: 161 };
    const { conn, calls } = fixture({
        slots: [current],
        characters: [{ id: slot.characterId, playerId: 2, name: "Rook", classId: 1, specs: "161,164", isMain: 1 }],
    });
    await editSetupSlots(conn, setup.id, [changeSpec(current, 164)]);
    assert.equal(calls.find(({ sql }) => sql.startsWith("INSERT INTO planner_slots")).params.at(-1), 164);
    await assert.rejects(editSetupSlots(conn, setup.id, [changeSpec({ ...current, specId: 164 }, 161)]), /slot changed/);
    await assert.rejects(editSetupSlots(conn, setup.id, [changeSpec(current, 163)]), /spec is no longer available/);
});

test("specs yield distinct raid roles in main-first order", () => {
    assert.deepEqual(characterRoles({ specs: [164, 163, 161] }), [CharacterRole.Melee, CharacterRole.Tank]);
    assert.deepEqual(characterRoles({ specs: [201, 202, 203] }), [CharacterRole.Heal, CharacterRole.Range]);
    assert.deepEqual(characterRoles({ specs: [284, 282, 283, 281] }), [CharacterRole.Tank, CharacterRole.Heal, CharacterRole.Range, CharacterRole.Melee]);
});

test("pool assignments use the main spec and replace a player's previous slot atomically", () => {
    const previous = { ...slot, position: 2 };
    const slots = new Map([[2, previous]]);
    const choice = { character: { id: "alt", specs: [201, 203] }, previous };
    const after = { characterId: "alt", specId: 201 };
    const before = { characterId: previous.characterId, specId: previous.specId };
    assert.deepEqual(assignCharacter(slots, choice, 2), [{ position: 2, before, after }]);
    assert.deepEqual(assignCharacter(slots, choice, BENCH_START), [
        { position: BENCH_START, before: null, after },
        { position: 2, before, after: null },
    ]);
    assert.deepEqual(changeSpec(previous, 161), {
        position: 2, before, after: { ...before, specId: 161 },
    });
});

test("dragging keeps the original source for conflict detection and ignores bench-to-bench moves", () => {
    const source = clearSlot(0, slot);
    const slots = new Map([[0, { ...slot, specId: 161 }]]);
    assert.deepEqual(moveCharacter(slots, source, 0), []);
    assert.deepEqual(moveCharacter(slots, clearSlot(BENCH_START, slot), BENCH_START + 1), []);
    assert.deepEqual(moveCharacter(slots, source, 1), [
        source,
        { position: 1, before: null, after: { characterId: slot.characterId, specId: slot.specId } },
    ]);
});

test("swapping slots writes both positions and preserves historical characters", async () => {
    const other = { ...slot, position: 1, playerId: 3, characterId: "other", name: "Other" };
    const { conn, calls } = fixture({ slots: [slot, other], rosterDeleted: true });
    const slots = new Map([[0, slot], [1, other]]);
    const { setup: updated } = await editSetupSlots(conn, setup.id, moveCharacter(slots, clearSlot(0, slot), 1));
    assert.deepEqual(updated.slots.map(({ position, name }) => [position, name]), [[0, "Other"], [1, "Rook"]]);
    assert.ok(!calls.some(({ sql }) => sql.includes("planner_characters")));
    assert.deepEqual(calls.find(({ sql }) => sql.startsWith("DELETE FROM planner_slots")).params, [1, [0, 1]]);
    const inserts = calls.filter(({ sql }) => sql.startsWith("INSERT INTO planner_slots"));
    assert.deepEqual(
        inserts.map(({ params }) => params.slice(1, 3)),
        [
            [0, 3],
            [1, 2],
        ]
    );
});

test("clearing a slot only deletes its position and preserves the other assignments", async () => {
    const other = { ...slot, position: 2, playerId: 3, characterId: "other" };
    const { conn, calls } = fixture({ slots: [slot, other] });
    const { setup: updated } = await editSetupSlots(conn, setup.id, [clearSlot(0, slot)]);
    assert.deepEqual(updated.slots.map(({ position }) => position), [2]);
    assert.deepEqual(calls.find(({ sql }) => sql.startsWith("DELETE FROM planner_slots")).params, [1, [0]]);
    assert.ok(!calls.some(({ sql }) => sql.startsWith("INSERT") || sql.includes("planner_characters")));
});

test("a conflicting move, removed group or locked setup rejects the entire edit", async () => {
    const { conn, calls } = fixture();
    const move = [
        { position: 0, before: slot, after: null },
        { position: 1, before: slot, after: slot },
    ];
    await assert.rejects(editSetupSlots(conn, setup.id, move), /slot changed/);
    await assert.rejects(editSetupSlots(conn, setup.id, [{ position: 20, before: null, after: slot }]), /slot changed/);
    await assert.rejects(editSetupSlots(fixture({ locked: 1 }).conn, setup.id, move), /locked/);
    assert.ok(calls.every(({ sql }) => sql.startsWith("SELECT")));
});

test("header edits leave historical slots and group counts untouched after roster deletion", async () => {
    const { conn, calls } = fixture({ rosterDeleted: true });
    const current = await requireSetup(conn, setup.id, setup.revision);
    const updated = await updateSetupHeader(conn, current, {
        ...setup, title: "Updated title", day: "2026-12-25", groupCount: 1, slots: [], createAttendanceDay: true,
    });
    assert.deepEqual(updated, { ...current, title: "Updated title", day: "2026-12-25", revision: 2 });
    assert.equal(calls.filter(({ sql }) => !sql.startsWith("SELECT")).length, 1);
    assert.ok(!calls.some(({ sql }) => /planner_days|planner_characters|planner_players/.test(sql)));
    assert.match(calls.at(-1).sql, /^UPDATE planner_setups SET title/);
});

test("missing characters warn only on unlocked setups, independently of attendance", () => {
    const slot = { position: BENCH_START, playerId: 1, characterId: "old" };
    const setup = { day: "2026-12-27", locked: false, slots: [slot] };
    const locked = { ...setup, locked: true };
    const characters = new Map();
    const attendance = new Map();
    assert.match(rosterWarning(setup, attendance, characters), /no longer on the roster/);
    assert.equal(rosterWarning(locked, attendance, characters), "");

    attendance.set(setup.day, new Map([[1, { status: "absent" }]]));
    assert.match(rosterWarning(setup, attendance, characters), /absent players.*no longer on the roster/);
    assert.equal(rosterWarning(locked, attendance, characters), "Setup has absent players.");

    characters.set(slot.characterId, { name: "Renamed" });
    assert.equal(rosterWarning(setup, new Map(), characters), "");
});

test("moving a deleted character preserves its snapshot and only increments the setup revision", async () => {
    const { conn, calls } = fixture({ rosterDeleted: true });
    const { setup: updated } = await editSetupSlots(conn, setup.id, moveCharacter(new Map([[0, slot]]), clearSlot(0, slot), 7));
    assert.equal(updated.revision, 2);
    assert.equal(updated.slots[0].position, 7);
    assert.deepEqual(calls.find(({ sql }) => sql.startsWith("INSERT INTO planner_slots")).params,
        [1, 7, 2, slot.characterId, "Rook", 1, null, 163]);
    assert.equal(calls.at(-1).sql, "UPDATE planner_setups SET revision = revision + 1 WHERE id = ?");
    assert.ok(!calls.some(({ sql }) => /planner_characters|planner_players/.test(sql)));
});

test("a failed replacement keeps both original positions intact", async () => {
    const { conn, calls } = fixture({ rosterDeleted: true });
    await assert.rejects(editSetupSlots(conn, setup.id, [
        { position: 0, before: slot, after: null },
        { position: 1, before: null, after: { characterId: "missing", specId: 163 } },
    ]), /no longer available/);
    assert.ok(calls.every(({ sql }) => sql.startsWith("SELECT")));
});

test("the bench exposes exactly one empty position after additions and removals", () => {
    const first = { ...slot, position: BENCH_START };
    const second = { ...slot, position: BENCH_START + 1 };
    assert.deepEqual(benchPositions([slot]), [40]);
    assert.deepEqual(benchPositions([first]), [40, 41]);
    assert.deepEqual(benchPositions([first, second]), [40, 41, 42]);
    assert.deepEqual(benchPositions([second]), [41, 42]);
    assert.deepEqual(benchPositions([]), [40]);
});

test("players can move to the bench and remain there when groups shrink", async () => {
    const { conn, calls } = fixture();
    await editSetupSlots(conn, setup.id, [
        { position: 0, before: slot, after: null },
        { position: BENCH_START, before: null, after: slot },
    ]);
    assert.equal(calls.find(({ sql }) => sql.startsWith("INSERT INTO planner_slots")).params[1], BENCH_START);
    const bench = { ...slot, position: BENCH_START };
    const { setup: resized } = await editSetupGroups(fixture({ slots: [bench] }).conn, setup.id, 4, 1, []);
    assert.equal(resized.slots[0].position, BENCH_START);
    await assert.rejects(
        editSetupSlots(conn, setup.id, [{ position: BENCH_START, before: null, after: slot }]),
        /only one slot/i
    );
});

test("setup bench attendance records Bench and clears any prior character", async () => {
    const { conn, calls } = fixture({ slots: [{ ...slot, position: BENCH_START }] });
    await recordSetupAttendance(conn, setup.id, setup.revision, 7);
    const write = calls.find(({ sql }) => sql.startsWith("INSERT INTO planner_attendance"));
    assert.deepEqual(write.params, [setup.day, slot.playerId, "benched", null, null, 7, "benched", null, null, 7]);
});

test("recording a setup creates its attendance day, preserves notes, and locks it", async () => {
    const { conn, calls } = fixture();
    await recordSetupAttendance(conn, setup.id, setup.revision, 7);
    const writes = calls.filter(({ sql }) => !sql.startsWith("SELECT"));
    assert.match(writes[0].sql, /^INSERT INTO planner_days/);
    assert.deepEqual(writes[0].params, [[[setup.day]]]);
    assert.match(
        writes[1].sql,
        /ON DUPLICATE KEY UPDATE status = \?, character_id = \?, character_name = \?, revision = \?$/
    );
    assert.deepEqual(writes[1].params, [
        setup.day,
        slot.playerId,
        "attended",
        slot.characterId,
        slot.name,
        7,
        "attended",
        slot.characterId,
        slot.name,
        7,
    ]);
    assert.deepEqual(writes[2].params, [1, 2, null, setup.id]);
});

test("locked setups block Discord actions and hide stale or unknown post warnings until unlocked", async () => {
    const locked = { ...setup, locked: true, discordChannel: "111:222", discordPostId: "333", revision: 4 };
    for (const action of ["create", "update", "delete"]) {
        const raid = action === "create" ? { ...locked, discordPostId: null } : locked;
        await assert.rejects(manageSetupPost({}, raid, action), /setup is locked/i);
    }
    for (const discordPostRevision of [2, null]) {
        const raid = { ...locked, discordPostRevision };
        assert.equal(discordWarning(raid), "");
        assert.match(discordWarning({ ...raid, locked: false }), /outdated/);
    }
});

test("locking and unlocking keep current Discord posts current and preserve outdated or unknown revisions", async () => {
    for (const [before, after] of [[4, 5], [2, 2], [null, null]]) {
        for (const locked of [0, 1]) {
            const { conn, calls } = fixture({
                locked,
                setup: { revision: 4, discordPostId: "333", discordPostRevision: before },
            });
            if (locked) await unlockSetup(conn, setup.id, 4);
            else await recordSetupAttendance(conn, setup.id, 4, 7);
            const write = calls.find(({ sql }) => sql.startsWith("UPDATE planner_setups"));
            assert.match(write.sql, /locked = \?, revision = \?, discord_post_revision = \?/);
            assert.deepEqual(write.params, [1 - locked, 5, after, setup.id]);
        }
    }
});

test("two characters from the same player cannot occupy slots in one setup", async () => {
    const characters = [
        { id: slot.characterId, playerId: 2, name: "Rook", classId: 1, specs: "163,161", isMain: 1 },
        { id: "alt-id", playerId: 2, name: "Finch", classId: 3, specs: "361", isMain: 0 },
    ];
    const { conn, calls } = fixture({ characters });
    await assert.rejects(
        editSetupSlots(conn, setup.id, [{ position: 1, before: null, after: { characterId: "alt-id", specId: 361 } }]),
        /only one slot/i
    );
    assert.ok(calls.every(({ sql }) => sql.startsWith("SELECT")));
});

test("a locked setup cannot be deleted or recorded again and unlocking does not write attendance", async () => {
    const { conn, calls } = fixture({ locked: 1 });
    await assert.rejects(deleteSetup(conn, setup.id, setup.revision), /setup is locked/i);
    await assert.rejects(recordSetupAttendance(conn, setup.id, setup.revision), /setup is locked/i);
    await unlockSetup(conn, setup.id, setup.revision);
    const writes = calls.filter(({ sql }) => !sql.startsWith("SELECT"));
    assert.equal(writes.length, 1);
    assert.deepEqual(writes[0].params, [0, 2, null, setup.id]);
});

test("setup deletion keeps shared or populated attendance days and removes an unused day", async () => {
    const examples = [
        { options: { otherSetup: true }, notice: /another setup/, deletesDay: false },
        { options: { attendance: [{ playerId: 2 }] }, notice: /recorded attendance/, deletesDay: false },
        { options: {}, notice: /empty attendance day was also deleted/, deletesDay: true },
    ];
    for (const { options, notice, deletesDay } of examples) {
        const { conn, calls } = fixture(options);
        assert.match((await deleteSetup(conn, setup.id, setup.revision)).notice, notice);
        assert.equal(
            calls.some(({ sql }) => sql.startsWith("DELETE FROM planner_days")),
            deletesDay
        );
    }
});
