import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { test } from "node:test";
import { runInNewContext } from "node:vm";
import { deflateRawSync, deflateSync } from "node:zlib";
import { transformSync } from "esbuild";

const require = createRequire(import.meta.url);
const loadSource = (path, imports = {}) => {
    const source = readFileSync(new URL(`../src/${path}`, import.meta.url), "utf8");
    const { code } = transformSync(source, { loader: "ts", format: "cjs" });
    const module = { exports: {} };
    runInNewContext(code, {
        module,
        exports: module.exports,
        Buffer,
        require: (name) => (Object.hasOwn(imports, name) ? imports[name] : require(name)),
    });
    return module.exports;
};
const parser = loadSource("server/importExport/parseProfessionData.ts");
const util = loadSource("server/api/util.ts");
const quietLogger = {
    Logger: class {
        logError() {}
    },
};
const encode = (text, deflate = deflateRawSync) => "DMSPE" + deflate(Buffer.from(text)).toString("base64");
const plain = (value) => JSON.parse(JSON.stringify(value));

test("profession exports accept raw/zlib DEFLATE, Unicode names, and deduplicate spell IDs", async () => {
    for (const deflate of [deflateRawSync, deflateSync]) {
        const parsed = await parser.parseProfessionExport(encode("Éowyn:171:300:2330,2331,2330", deflate));
        assert.deepEqual(plain(parsed.data), {
            characterName: "Éowyn",
            skillLineId: 171,
            skillLevel: 300,
            recipeSpellIds: [2330, 2331],
        });
    }
    assert.equal((await parser.parseProfessionExport(encode("A:171:0:"))).data.skillLevel, 0);
    assert.equal(
        (await parser.parseProfessionExport(encode("A:171:4294967295:4294967295"))).data.recipeSpellIds[0],
        4294967295
    );
});

test("malformed export fields, IDs, base64, and compressed data are rejected", async () => {
    const invalidFields = [
        "A:171:300",
        "A:171:300:2330:extra",
        ":171:300:",
        " A:171:300:",
        "A\nB:171:300:",
        `${"A".repeat(31)}:171:300:`,
        "A:0:300:",
        "A:171.5:300:",
        "A:171abc:300:",
        "A:171:-1:",
        "A:171:4294967296:",
        "A:171:300:0",
        "A:171:300:2330,",
        "A:171:300:1.5",
        "A:171:300:4294967296",
    ];
    for (const input of [
        undefined,
        null,
        {},
        123,
        "",
        "!!!!",
        "A",
        "YWJj",
        "YQ===",
        ...invalidFields.map((value) => encode(value)),
    ]) {
        const result = await parser.parseProfessionExport(input);
        assert.ok(result.error, `Expected invalid export: ${String(input)}`);
        assert.equal(result.data, undefined);
    }
    const invalidUtf8 = "DMSPE" + deflateRawSync(Buffer.from([0xff])).toString("base64");
    assert.ok((await parser.parseProfessionExport(invalidUtf8)).error);
});

test("inflated and encoded export size limits reject oversized payloads", async () => {
    for (const input of ["A".repeat(256 * 1024 + 1), encode("A".repeat(256 * 1024 + 1))]) {
        assert.ok((await parser.parseProfessionExport(input)).error);
    }
});

const routeFixture = (options = {}) => {
    const calls = [],
        audits = [];
    const auth = Object.hasOwn(options, "auth")
        ? options.auth
        : { validLogin: true, user: { loginId: "user1", userName: "User", permissions: 0 }, hasPermission: () => false };
    const { professionsRouter } = loadSource("server/api/routes/professions.ts", {
        "../auth": { getAuthFromRequest: async () => auth },
        "../util": util,
        "@/server/Logger": quietLogger,
        "@/server/importExport/parseProfessionData": parser,
        "@/server/database/tableFunctions/professions": {
            deleteUserProfession: async (...args) => {
                calls.push(["delete", ...args]);
                return options.deleteResult ?? { affectedRows: 1 };
            },
            updateUserProfession: async (...args) => {
                calls.push(["update", ...args]);
                return options.updateResult ?? { professionId: 7 };
            },
            getProfessionList: async () => {
                calls.push(["list"]);
                if (options.throwDb) throw new Error("DB unavailable");
                return options.listResult ?? { rows: [] };
            },
            getProfessionDetails: async (id) => {
                calls.push(["details", id]);
                return options.detailResult ?? { row: { skillLineId: id, recipes: [] } };
            },
        },
        "@/server/database/tableFunctions/audit": { addAuditEntry: async (...args) => audits.push(args) },
    });
    const request = async (method, path, req = {}) => {
        const layer = professionsRouter.stack.find(
            ({ route }) =>
                route?.methods[method] && (Array.isArray(route.path) ? route.path.includes(path) : route.path === path)
        );
        assert.ok(layer, `Missing route ${method} ${path}`);
        let status = 200,
            body;
        const res = {
            status: (code) => {
                status = code;
                return res;
            },
            send: (value) => {
                body = value;
            },
        };
        await layer.route.stack[0].handle({ body: {}, params: {}, query: {}, ...req }, res);
        return { status, body: plain(body) };
    };
    return { request, calls, audits };
};

test("profession writes require login and propagate auth database failures", async () => {
    for (const [auth, expected] of [
        [undefined, 401],
        [{ validLogin: false }, 401],
        [{ isDbError: true }, 500],
    ]) {
        const routes = routeFixture({ auth });
        for (const [method, path] of [
            ["post", "/update"],
            ["post", "/delete"],
        ]) {
            assert.equal((await routes.request(method, path)).status, expected);
        }
        assert.equal(routes.calls.length, 0);
    }
});

test("public profession reads hide account IDs while authenticated reads retain them", async () => {
    for (const auth of [undefined, { validLogin: false }, { isDbError: true }, { validLogin: true }]) {
        const character = { userId: "user1", characterName: "Alice", skillLevel: 300 };
        const routes = routeFixture({
            auth,
            listResult: { rows: [{ skillLineId: 171, characters: [{ ...character }] }] },
            detailResult: {
                row: {
                    skillLineId: 171,
                    characters: [{ ...character }],
                    recipes: [{ recipeSpellId: 2330, characters: [{ ...character }] }],
                },
            },
        });
        const expectedId = auth?.validLogin ? "user1" : "";
        const list = await routes.request("get", "/list");
        assert.equal(list.status, 200);
        assert.equal(list.body.list[0].characters[0].userId, expectedId);
        for (const [path, request] of [
            ["/profession", { query: { skillLineId: "171" } }],
            ["/profession/:skillLineId", { params: { skillLineId: "171" } }],
        ]) {
            const detail = await routes.request("get", path, request);
            assert.equal(detail.status, 200);
            assert.equal(detail.body.profession.characters[0].userId, expectedId);
            assert.equal(detail.body.profession.recipes[0].characters[0].userId, expectedId);
        }
    }
});

test("logged-in users without permission bits can update only their own account", async () => {
    const routes = routeFixture();
    const result = await routes.request("post", "/update", {
        body: { input: encode("Alice:171:300:2330,2330"), userId: "victim" },
    });
    assert.equal(result.status, 200);
    assert.equal(result.body.recipeCount, 1);
    assert.equal(routes.calls[0][1], "user1");
    assert.deepEqual(plain(routes.calls[0][2].recipeSpellIds), [2330]);
    assert.equal(routes.audits[0][0], "user1");
    assert.equal((await routes.request("get", "/list")).status, 200);
    assert.equal((await routes.request("get", "/profession", { query: { skillLineId: "171" } })).status, 200);
    assert.equal((await routes.request("get", "/profession/:skillLineId", { params: { skillLineId: "171" } })).status, 200);
});

test("invalid exports and unknown profession recipes return 400 without an audit", async () => {
    const malformed = routeFixture();
    assert.equal((await malformed.request("post", "/update", { body: null })).status, 400);
    assert.equal(malformed.calls.length, 0);
    const unknown = routeFixture({ updateResult: { validationError: "Unknown recipe spells for this profession." } });
    assert.equal((await unknown.request("post", "/update", { body: { input: encode("Alice:171:300:999") } })).status, 400);
    assert.equal(unknown.audits.length, 0);
});

test("profession lookup rejects malformed IDs and returns 404 for unknown professions", async () => {
    const routes = routeFixture();
    for (const skillLineId of [undefined, "", "171abc", "1.5", "-1", "0", "4294967296", ["171"], {}]) {
        assert.equal((await routes.request("get", "/profession", { query: { skillLineId } })).status, 400);
    }
    assert.equal(routes.calls.length, 0);
    const missing = routeFixture({ detailResult: {} });
    assert.equal((await missing.request("get", "/profession", { query: { skillLineId: "999" } })).status, 404);
});

test("database errors return 500 for every profession endpoint", async () => {
    const routes = routeFixture({
        updateResult: { isError: true },
        deleteResult: { isError: true },
        listResult: { isError: true },
        detailResult: { isError: true },
    });
    assert.equal((await routes.request("post", "/update", { body: { input: encode("Alice:171:300:") } })).status, 500);
    assert.equal(
        (await routes.request("post", "/delete", { body: { characterName: "Alice", skillLineId: 171 } })).status,
        500
    );
    assert.equal((await routes.request("get", "/list")).status, 500);
    assert.equal((await routes.request("get", "/profession", { query: { skillLineId: "171" } })).status, 500);
    assert.equal((await routeFixture({ throwDb: true }).request("get", "/list")).status, 500);
});

test("profession deletion uses the logged-in account even when another user ID is supplied", async () => {
    const routes = routeFixture();
    const result = await routes.request("post", "/delete", {
        body: { characterName: "Alice", skillLineId: 171, userId: "victim" },
    });
    assert.equal(result.status, 200);
    assert.deepEqual(plain(routes.calls), [["delete", "user1", "Alice", 171]]);
    assert.equal(routes.audits.length, 1);
    assert.equal(routes.audits[0][0], "user1");
});

test("invalid delete requests fail before database changes or audit entries", async () => {
    const valid = { characterName: "Alice", skillLineId: 171 };
    const bodies = [
        null,
        [],
        {},
        ...[undefined, null, 1, "", " Alice", "A\nB", "A:B", "A".repeat(31)].map((characterName) => ({
            ...valid,
            characterName,
        })),
        ...[undefined, null, "171", 0, -1, 1.5, NaN, Infinity, 0x100000000].map((skillLineId) => ({
            ...valid,
            skillLineId,
        })),
    ];
    for (const body of bodies) {
        const routes = routeFixture();
        assert.equal((await routes.request("post", "/delete", { body })).status, 400);
        assert.equal(routes.calls.length, 0);
        assert.equal(routes.audits.length, 0);
    }
});

test("missing or unowned profession entries return 404 without auditing a deletion", async () => {
    const routes = routeFixture({ deleteResult: { affectedRows: 0 } });
    assert.equal(
        (await routes.request("post", "/delete", { body: { characterName: "Alice", skillLineId: 171 } })).status,
        404
    );
    assert.equal(routes.audits.length, 0);
});

test("database deletion is scoped to account, character, and profession", async () => {
    const professions = [
        { userId: "user1", characterName: "Alice", skillLineId: 171 },
        { userId: "user2", characterName: "Alice", skillLineId: 171 },
        { userId: "user1", characterName: "Alt", skillLineId: 171 },
        { userId: "user1", characterName: "Alice", skillLineId: 185 },
    ];
    const db = loadSource("server/database/tableFunctions/professions.ts", {
        "@/server/Logger": quietLogger,
        "../database": {
            queryDb: async (sql, [userId, characterName, skillLineId]) => {
                assert.match(sql, /WHERE user_id=\? AND character_name=\? AND skill_line_id=\?/);
                const index = professions.findIndex(
                    (row) => row.userId === userId && row.characterName === characterName && row.skillLineId === skillLineId
                );
                if (index < 0) return { affectedRows: 0 };
                professions.splice(index, 1);
                return { affectedRows: 1 };
            },
        },
    });
    assert.equal((await db.deleteUserProfession("user1", "Alice", 171)).affectedRows, 1);
    assert.equal((await db.deleteUserProfession("user1", "Alice", 171)).affectedRows, 0);
    assert.deepEqual(professions, [
        { userId: "user2", characterName: "Alice", skillLineId: 171 },
        { userId: "user1", characterName: "Alt", skillLineId: 171 },
        { userId: "user1", characterName: "Alice", skillLineId: 185 },
    ]);
});

test("database deletion failures are reported instead of returning success", async () => {
    const db = loadSource("server/database/tableFunctions/professions.ts", {
        "@/server/Logger": quietLogger,
        "../database": {
            queryDb: async () => {
                throw new Error("Delete failed");
            },
        },
    });
    assert.deepEqual(plain(await db.deleteUserProfession("user1", "Alice", 171)), { isError: true, affectedRows: 0 });
});

const dbFixture = (options = {}) => {
    const events = [],
        writes = [];
    const state = {
        professions: [
            { id: 1, user_id: "user1", character_name: "Alice", skill_line_id: 171, skill_level: 100 },
            { id: 2, user_id: "user1", character_name: "Alt", skill_line_id: 171, skill_level: 200 },
            { id: 3, user_id: "user2", character_name: "Alice", skill_line_id: 171, skill_level: 300 },
            { id: 4, user_id: "user1", character_name: "Alice", skill_line_id: 185, skill_level: 150 },
        ],
        recipes: [
            [1, 2330],
            [1, 2332],
            [2, 2330],
            [3, 2330],
            [4, 2538],
        ],
    };
    const referenceRecipes = new Map([
        [171, [2330, 2331, 2332]],
        [185, [2538]],
    ]);
    let snapshot;
    const conn = {
        beginTransaction: async () => {
            snapshot = structuredClone(state);
            events.push("begin");
        },
        commit: async () => events.push("commit"),
        rollback: async () => {
            Object.assign(state, snapshot);
            events.push("rollback");
        },
        release: () => events.push("release"),
        query: async (sql, values) => {
            if (sql.startsWith("SELECT skill_line_id"))
                return [referenceRecipes.has(values[0]) ? [{ skill_line_id: values[0] }] : []];
            if (sql.startsWith("SELECT recipe_spell_id"))
                return [
                    (referenceRecipes.get(values[0]) ?? [])
                        .filter((id) => values[1].includes(id))
                        .map((id) => ({ recipe_spell_id: id })),
                ];
            writes.push(sql);
            if (sql.startsWith("INSERT INTO user_professions")) {
                const [userId, characterName, skillLineId, skillLevel] = values;
                let row = state.professions.find(
                    (row) =>
                        row.user_id === userId && row.character_name === characterName && row.skill_line_id === skillLineId
                );
                if (!row) {
                    row = { id: 5, user_id: userId, character_name: characterName, skill_line_id: skillLineId };
                    state.professions.push(row);
                }
                row.skill_level = skillLevel;
                return [{ insertId: row.id }];
            }
            if (sql.startsWith("DELETE FROM user_profession_recipes")) {
                state.recipes = state.recipes.filter(([id]) => id !== values[0]);
            } else if (sql.startsWith("INSERT INTO user_profession_recipes")) {
                if (options.failInsert) throw new Error("Insert failed");
                state.recipes.push(...plain(values[0]));
            } else assert.fail(`Unexpected query: ${sql}`);
            return [{}];
        },
    };
    const db = loadSource("server/database/tableFunctions/professions.ts", {
        "@/server/Logger": quietLogger,
        "../database": {
            getConnection: async () => {
                if (options.failConnection) throw new Error("Connection failed");
                return conn;
            },
        },
    });
    return { ...db, state, events, writes };
};
const exportData = (changes = {}) => ({
    characterName: "Alice",
    skillLineId: 171,
    skillLevel: 300,
    recipeSpellIds: [2331],
    ...changes,
});

test("recipe replacement preserves other characters, other users, other professions, and the existing row ID", async () => {
    const db = dbFixture();
    const result = await db.updateUserProfession("user1", exportData());
    assert.equal(result.professionId, 1);
    assert.deepEqual(db.state.recipes, [
        [2, 2330],
        [3, 2330],
        [4, 2538],
        [1, 2331],
    ]);
    assert.equal(db.state.professions[0].skill_level, 300);
    assert.equal(db.state.professions[1].skill_level, 200);
    assert.deepEqual(db.events, ["begin", "commit", "release"]);
});

test("new characters are inserted and an empty export clears only the selected character's recipes", async () => {
    const inserted = dbFixture();
    assert.equal((await inserted.updateUserProfession("user1", exportData({ characterName: "New" }))).professionId, 5);
    assert.ok(inserted.state.recipes.some(([id, spell]) => id === 5 && spell === 2331));
    const cleared = dbFixture();
    assert.equal((await cleared.updateUserProfession("user1", exportData({ recipeSpellIds: [] }))).professionId, 1);
    assert.deepEqual(cleared.state.recipes, [
        [2, 2330],
        [3, 2330],
        [4, 2538],
    ]);
});

test("unknown professions and spells from another profession fail before any writes", async () => {
    for (const changes of [
        { skillLineId: 999, recipeSpellIds: [] },
        { recipeSpellIds: [2538] },
        { recipeSpellIds: [2330, 999] },
    ]) {
        const db = dbFixture();
        const original = structuredClone(db.state);
        assert.ok((await db.updateUserProfession("user1", exportData(changes))).validationError);
        assert.deepEqual(db.state, original);
        assert.equal(db.writes.length, 0);
        assert.deepEqual(db.events, ["begin", "rollback", "release"]);
    }
});

test("failed recipe inserts roll back both the skill level and old recipes", async () => {
    const db = dbFixture({ failInsert: true });
    const original = structuredClone(db.state);
    assert.equal((await db.updateUserProfession("user1", exportData())).isError, true);
    assert.deepEqual(db.state, original);
    assert.deepEqual(db.events, ["begin", "rollback", "release"]);
    const unavailable = dbFixture({ failConnection: true });
    assert.equal((await unavailable.updateUserProfession("user1", exportData())).isError, true);
});

test("profession summaries include each character's account, name and skill level, and empty lists for unused professions", async () => {
    const db = loadSource("server/database/tableFunctions/professions.ts", {
        "@/server/Logger": quietLogger,
        "../database": {
            querySelect: async (sql) =>
                sql.includes("FROM user_professions")
                    ? {
                          rows: [
                              { user_id: "user1", character_name: "Alice", skill_line_id: 171, skill_level: 300 },
                              { user_id: "user2", character_name: "Alice", skill_line_id: 171, skill_level: 200 },
                              { user_id: "user1", character_name: "Alt", skill_line_id: 171, skill_level: 0 },
                          ],
                      }
                    : {
                          rows: [
                              {
                                  skill_line_id: 171,
                                  skill_line_name: "Alchemy",
                                  known_recipe_count: "2",
                                  total_recipe_count: "3",
                              },
                              {
                                  skill_line_id: 185,
                                  skill_line_name: "Cooking",
                                  known_recipe_count: "0",
                                  total_recipe_count: "1",
                              },
                          ],
                      },
        },
    });
    assert.deepEqual(plain((await db.getProfessionList()).rows), [
        {
            skillLineId: 171,
            skillLineName: "Alchemy",
            characters: [
                { userId: "user1", characterName: "Alice", skillLevel: 300 },
                { userId: "user2", characterName: "Alice", skillLevel: 200 },
                { userId: "user1", characterName: "Alt", skillLevel: 0 },
            ],
            knownRecipeCount: 2,
            totalRecipeCount: 3,
        },
        { skillLineId: 185, skillLineName: "Cooking", characters: [], knownRecipeCount: 0, totalRecipeCount: 1 },
    ]);
});

test("profession list returns an error if either summary or character lookup fails", async () => {
    for (const failCharacters of [false, true]) {
        const db = loadSource("server/database/tableFunctions/professions.ts", {
            "@/server/Logger": quietLogger,
            "../database": {
                querySelect: async (sql) => ({
                    rows: [],
                    isError: sql.includes("FROM user_professions") === failCharacters,
                }),
            },
        });
        assert.deepEqual(plain(await db.getProfessionList()), { isError: true, rows: [] });
    }
});

test("profession details include all recipe aliases and learners, unknown recipes, and characters with no recipes", async () => {
    const alice = { id: 1, user_id: "user1", character_name: "Alice", skill_line_id: 171, skill_level: 300 };
    const alt = { id: 2, user_id: "user1", character_name: "Alt", skill_line_id: 171, skill_level: 200 };
    const db = loadSource("server/database/tableFunctions/professions.ts", {
        "@/server/Logger": quietLogger,
        "../database": {
            querySelectSingle: async () => ({ row: { skill_line_id: 171, skill_line_name: "Alchemy" } }),
            querySelect: async (sql, values) => {
                assert.equal(values[0], 171);
                if (sql.includes("SELECT * FROM profession_recipe_data"))
                    return {
                        rows: [
                            { skill_line_id: 171, recipe_spell_id: 2330, recipe_spell_icon_name: "potion" },
                            { skill_line_id: 171, recipe_spell_id: 2331, recipe_spell_icon_name: "other" },
                        ],
                    };
                if (sql.includes("FROM profession_recipe_names"))
                    return {
                        rows: [
                            { recipe_spell_id: 2330, recipe_spell_name: "Minor Healing Potion" },
                            { recipe_spell_id: 2330, recipe_spell_name: "Schwacher Heiltrank" },
                        ],
                    };
                return {
                    rows: [
                        { ...alice, recipe_spell_id: 2330 },
                        { ...alice, recipe_spell_id: 999 },
                        { ...alt, recipe_spell_id: null },
                    ],
                };
            },
        },
    });
    const result = plain((await db.getProfessionDetails(171)).row);
    assert.equal(result.characters.length, 2);
    assert.equal(result.recipes.length, 2);
    assert.deepEqual(result.recipes[0].names, ["Minor Healing Potion", "Schwacher Heiltrank"]);
    assert.deepEqual(result.recipes[0].characters, [{ userId: "user1", characterName: "Alice", skillLevel: 300 }]);
    assert.deepEqual(result.recipes[1].characters, []);
});
