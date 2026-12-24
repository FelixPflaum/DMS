import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import ts from "typescript";

async function moduleUrl(path) {
    const source = await readFile(new URL(path, import.meta.url), "utf8");
    const { outputText } = ts.transpileModule(source, {
        compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext },
    });
    const code = outputText.includes("@/shared/planner") ? outputText.replace("@/shared/planner", sharedUrl) : outputText;
    return `data:text/javascript;base64,${Buffer.from(code).toString("base64")}`;
}
const sharedUrl = await moduleUrl("../src/shared/planner.ts");
const { benchPositions, benchStart } = await import(sharedUrl);
async function loadModule(path) {
    return import(await moduleUrl(path));
}
const {
    addAttendanceDays,
    deleteSetup,
    editSetupGroups,
    editSetupSlots,
    recordSetupAttendance,
    saveAttendance,
    saveRaidPlayer,
    saveSetup,
    unlockSetup,
} = await loadModule("../src/server/database/tableFunctions/planner.ts");
const { indexPlanner, applyPlannerUpdate, setupSheetText } = await loadModule("../src/client/data/planner.ts");

test("sheet export keeps groups side by side, preserves empty cells and excludes the bench", () => {
    const text = setupSheetText({
        groupCount: 3,
        slots: [
            { position: benchStart, name: "Bench player" },
            { position: 14, name: "Last" },
            { position: 0, name: "First" },
            { position: 6, name: "Second" },
        ],
    });
    assert.equal(text, "First\t\t\n\tSecond\t\n\t\t\n\t\t\n\t\tLast");
});

test("sheet export treats character names as single text cells", () => {
    const text = setupSheetText({ groupCount: 1, slots: [{ position: 0, name: "=1+2\tA\nB" }] });
    assert.equal(text, "Group 1\n'=1+2 A B\n\n\n\n");
});

const setup = { id: 1, revision: 1, title: "Guild raid", day: "2026-12-24", groupCount: 4, locked: 0 };
const slot = {
    setupId: 1,
    position: 0,
    playerId: 2,
    characterId: "character-id",
    name: "Rook",
    classId: 1,
    roles: "tank,dps",
    mainName: null,
    role: "tank",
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
                if (!sql.startsWith("SELECT")) return [{ affectedRows: 1 }];
                if (sql.includes("FROM planner_slots")) return [options.slots ?? [slot]];
                if (sql.includes("FROM planner_setups WHERE day")) return [options.otherSetup ? [{ id: 3 }] : []];
                if (sql.includes("FROM planner_setups")) return [[{ ...setup, locked: options.locked ?? 0 }]];
                if (sql.includes("FROM planner_players"))
                    return [options.players ?? (options.rosterDeleted ? [] : [{ id: 2, revision: 1 }])];
                if (sql.includes("FROM planner_characters"))
                    return [
                        options.characters ?? [
                            { playerId: 2, name: "Rook", isMain: 1, roles: "tank", id: slot.characterId },
                        ],
                    ];
                if (sql.includes("FROM planner_days")) return [[{ day: setup.day }]];
                if (sql.includes("FROM planner_attendance")) return [options.hasAttendance ? [{ playerId: 2 }] : []];
                throw new Error(`Unexpected SQL: ${sql}`);
            },
        },
    };
}

test("roster names are unique across mains and alts on create and edit, ignoring case", async () => {
    const { conn, calls } = fixture({
        players: [
            { id: 2, revision: 1 },
            { id: 3, revision: 1 },
        ],
        characters: [
            { id: "main", playerId: 2, name: "Rook", classId: 1, roles: "tank", isMain: 1 },
            { id: "alt", playerId: 2, name: "Finch", classId: 3, roles: "dps", isMain: 0 },
            { id: "other", playerId: 3, name: "Crow", classId: 1, roles: "tank", isMain: 1 },
        ],
    });
    const main = { id: "", name: "FINCH", classId: 1, roles: ["tank"], main: true };
    const other = { ...main, id: "other", name: "Crow" };
    await assert.rejects(saveRaidPlayer(conn, null, 0, [main]), /already in the roster/);
    await assert.rejects(saveRaidPlayer(conn, 3, 1, [{ ...other, name: "rook" }]), /already in the roster/);
    await assert.rejects(
        saveRaidPlayer(conn, 3, 1, [other, { ...main, name: "crow", main: false }]),
        /already in the roster/
    );
    assert.ok(calls.every(({ sql }) => sql.startsWith("SELECT")));
    assert.equal(await saveRaidPlayer(conn, 3, 1, [other]), 3);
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

test("live batches apply once, detect gaps and preserve setup history across cascades", () => {
    const data = indexPlanner({ revision: 1, players: [{ id: 2 }], days: [], attendance: [], setups: [setup] });
    const entry = { day: setup.day, playerId: 2, status: "attended", revision: 2 };
    const update = { revision: 2, changes: { day: setup.day, attendance: [entry], setup: { ...setup, locked: true } } };
    const next = applyPlannerUpdate(data, update);
    assert.equal(next.attendance.get(setup.day).get(2), entry);
    assert.equal(next.setups[0].locked, true);
    assert.equal(data.attendance.size, 0);
    assert.equal(applyPlannerUpdate(next, update), next);
    assert.equal(applyPlannerUpdate(next, { ...update, revision: 4 }), undefined);
    const removed = applyPlannerUpdate(next, { revision: 3, changes: { deletedPlayer: 2 } });
    assert.equal(removed.attendance.get(setup.day).size, 0);
    assert.equal(removed.players.length, 0);
    assert.equal(next.attendance.get(setup.day).size, 1);
    const noDay = applyPlannerUpdate(next, { revision: 3, changes: { deletedDay: setup.day } });
    assert.equal(noDay.days.length, 0);
    assert.equal(noDay.attendance.size, 0);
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
    const updated = await editSetupGroups(conn, setup.id, 4, 3, [last]);
    const next = applyPlannerUpdate(viewer, { revision: 11, changes: { setup: updated } });
    assert.equal(next.setups[0].groupCount, 3);
    assert.equal(next.setups[0].revision, 2);
    assert.deepEqual(
        next.setups[0].slots.map((item) => item.characterId),
        [slot.characterId]
    );
    assert.deepEqual(calls.find(({ sql }) => sql.startsWith("DELETE")).params, [setup.id, 15, benchStart]);
    const expanded = await editSetupGroups(fixture().conn, setup.id, 4, 8, []);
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
        characters: [{ id: "new", name: "Oak", playerId: 3, isMain: 1, roles: "heal", classId: 5 }],
    });
    await editSetupSlots(conn, setup.id, [{ position: 1, before: null, after: { characterId: "new", role: "heal" } }]);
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
            { id: slot.characterId, playerId: 2, name: "Rook", classId: 1, roles: "tank", isMain: 1 },
            { id: "alt", playerId: 2, name: "Finch", classId: 3, roles: "dps", isMain: 0 },
        ],
    });
    await editSetupSlots(conn, setup.id, [
        { position: benchStart, before: null, after: { characterId: "alt", role: "dps" } },
        { position: 0, before: slot, after: null },
    ]);
    assert.deepEqual(calls.find(({ sql }) => sql.startsWith("DELETE FROM planner_slots")).params, [1, [0]]);
    const inserts = calls.filter(({ sql }) => sql.startsWith("INSERT INTO planner_slots"));
    assert.deepEqual(
        inserts.map(({ params }) => params.slice(1, 5)),
        [[benchStart, 2, "alt", "Finch"]]
    );
});

test("swapping slots writes both positions and preserves historical characters", async () => {
    const other = { ...slot, position: 1, playerId: 3, characterId: "other", name: "Other" };
    const { conn, calls } = fixture({ slots: [slot, other], rosterDeleted: true });
    await editSetupSlots(conn, setup.id, [
        { position: 0, before: slot, after: other },
        { position: 1, before: other, after: slot },
    ]);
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

test("editing a date or title keeps the slot snapshot after roster deletion", async () => {
    const { conn, calls } = fixture({ rosterDeleted: true });
    await saveSetup(conn, setup.id, setup.revision, {
        ...setup,
        title: "Updated title",
        createAttendanceDay: false,
        slots: [{ position: 7, characterId: slot.characterId, role: slot.role }],
    });
    const savedSlot = calls.find(({ sql }) => sql.startsWith("INSERT INTO planner_slots"));
    assert.deepEqual(savedSlot.params, [1, 7, 2, slot.characterId, "Rook", 1, "tank,dps", null, "tank"]);
    assert.ok(!calls.some(({ sql }) => sql.startsWith("INSERT INTO planner_days")));
});

test("the bench exposes exactly one empty position after additions and removals", () => {
    const first = { ...slot, position: benchStart };
    const second = { ...slot, position: benchStart + 1 };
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
        { position: benchStart, before: null, after: slot },
    ]);
    assert.equal(calls.find(({ sql }) => sql.startsWith("INSERT INTO planner_slots")).params[1], benchStart);
    const bench = { ...slot, position: benchStart };
    const resized = await editSetupGroups(fixture({ slots: [bench] }).conn, setup.id, 4, 1, []);
    assert.equal(resized.slots[0].position, benchStart);
    await assert.rejects(
        editSetupSlots(conn, setup.id, [{ position: benchStart, before: null, after: slot }]),
        /only one slot/i
    );
});

test("setup bench attendance records Bench and clears any prior character", async () => {
    const { conn, calls } = fixture({ slots: [{ ...slot, position: benchStart }] });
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
    assert.match(writes[2].sql, /^UPDATE planner_setups SET locked = 1, revision = revision \+ 1/);
});

test("two characters from the same player cannot occupy slots in one setup", async () => {
    const characters = [
        { id: slot.characterId, playerId: 2, name: "Rook", classId: 1, roles: "tank,dps", isMain: 1 },
        { id: "alt-id", playerId: 2, name: "Finch", classId: 3, roles: "dps", isMain: 0 },
    ];
    const { conn, calls } = fixture({ characters });
    await assert.rejects(
        saveSetup(conn, setup.id, setup.revision, {
            ...setup,
            createAttendanceDay: true,
            slots: [
                { position: 0, characterId: slot.characterId, role: "tank" },
                { position: 1, characterId: "alt-id", role: "dps" },
            ],
        }),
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
    assert.match(writes[0].sql, /^UPDATE planner_setups SET locked = 0/);
});

test("setup deletion keeps shared or populated attendance days and removes an unused day", async () => {
    const examples = [
        { options: { otherSetup: true }, notice: /another setup/, deletesDay: false },
        { options: { hasAttendance: true }, notice: /recorded attendance/, deletesDay: false },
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
