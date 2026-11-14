import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { test } from "node:test";
import { runInNewContext } from "node:vm";
import { transformSync } from "esbuild";

const require = createRequire(import.meta.url);
const loadSource = (name, imports = {}, globals = {}) => {
    const source = readFileSync(new URL(`../src/server/database/dbcLoader/${name}.ts`, import.meta.url), "utf8");
    const { code } = transformSync(source, { loader: "ts", format: "cjs" });
    const module = { exports: {} };
    runInNewContext(code, {
        module,
        exports: module.exports,
        process,
        URL,
        ...globals,
        require: (name) => (Object.hasOwn(imports, name) ? imports[name] : require(name)),
    });
    return module.exports;
};
const reader = loadSource("dbcReader");
const locales = ["enUS", "deDE", "esES", "esMX", "frFR", "itIT", "koKR", "ptBR", "ruRU", "zhCN", "zhTW"];
const logger = { log() {}, logError() {} };

test("DBC reader preserves localized strings, decimal-looking names, quotes, and CRLF records", () => {
    const rows = reader.readDBCSVtoMap(
        '\uFEFFID,Name_lang,Value\r\n1,"1.5 Potion, ""Improved""",1.5\r\n2,"鍊金術\r\n配方",2\r\n3,123,3\r\n',
        "ID"
    );
    assert.equal(rows.get(1).Name_lang, '1.5 Potion, "Improved"');
    assert.equal(rows.get(1).Value, 1.5);
    assert.equal(rows.get(2).Name_lang, "鍊金術\n配方");
    assert.equal(rows.get(3).Name_lang, "123");
});

const utility = (settings = {}, fetch = async () => assert.fail("Unexpected fetch"), fs = {}) => {
    const writes = [];
    const util = loadSource(
        "dbcUtil",
        {
            "@/server/config": { getConfig: () => ({ itemDataVersion: "classic_era" }) },
            "../tableFunctions/settings": {
                getSetting: async (key) => ({ row: Object.hasOwn(settings, key) ? { svalue: settings[key] } : undefined }),
                setSetting: async (key, value) => {
                    writes.push([key, value]);
                    return {};
                },
            },
            "./dbcReader": reader,
            "node:fs/promises": fs,
        },
        { fetch }
    );
    return { util, writes };
};

test("DBC build checks support Wago filenames and all downloads pin build and locale", async () => {
    const requests = [];
    const { util } = utility({}, async (url, options) => {
        requests.push([new URL(url), options]);
        return {
            status: 200,
            headers: new Headers({ "content-disposition": 'attachment; filename="SkillLine.1.15.9.70576.csv"' }),
            text: async () => "ID,Name_lang\n1,Test\n",
        };
    });
    const build = await util.getCurrentDbcBuild("SkillLine");
    assert.equal(build.version, "1.15.9.70576");
    assert.equal(build.build, 70576);
    assert.equal(requests[0][0].searchParams.get("branch"), "wow_classic_era");
    assert.equal(requests[0][1].method, "HEAD");
    await util.loadDbc("SpellName", build.version, ["ID", "Name_lang"], "deDE");
    assert.equal(requests[1][0].searchParams.get("build"), build.version);
    assert.equal(requests[1][0].searchParams.get("locale"), "deDE");
    assert.equal(requests[1][0].searchParams.has("branch"), false);
});

test("invalid DBC responses fail before data can be imported", async () => {
    for (const response of [
        { status: 503 },
        { status: 200, text: async () => "<html>Error</html>" },
        { status: 200, text: async () => "ID,Name_lang\n" },
    ]) {
        const { util } = utility({}, async () => response);
        await assert.rejects(util.loadDbc("SpellName", "1.15.9.70576", ["ID", "Name_lang"]));
    }
});

test("hourly checks do not postpone the next check on every startup, and failures remain retryable", async () => {
    const { util, writes } = utility({ profDbLastCheck: String(Date.now()) });
    let updates = 0;
    await util.checkAndUpdateDb(logger, "profDb", "unused-force-flag", async () => {
        updates++;
        return true;
    });
    assert.equal(updates, 0);
    assert.equal(writes.length, 0);
    const failed = utility();
    await failed.util.checkAndUpdateDb(logger, "profDb", "unused-force-flag", async () => {
        throw new Error("Download failed");
    });
    assert.equal(failed.writes.length, 0);
    await failed.util.checkAndUpdateDb(logger, "profDb", "unused-force-flag", async () => true);
    assert.equal(failed.writes[0][0], "profDbLastCheck");
});

test("both loaders share the conditional listfile cache lookup", async () => {
    let fetches = 0;
    const { util } = utility(
        {},
        async (_url, { headers }) => {
            fetches++;
            assert.equal(headers["If-None-Match"], '"cached"');
            return { status: 304 };
        },
        { readFile: async () => JSON.stringify({ etag: '"cached"', lastModified: null, icons: { 123: "Test_Icon" } }) }
    );
    const first = await util.getListfileIcons(logger);
    const second = await util.getListfileIcons(logger);
    assert.equal(first[123], "Test_Icon");
    assert.equal(first, second);
    assert.equal(fetches, 1);
});

const professionFixture = (options = {}) => {
    const requests = [],
        events = [],
        inserts = new Map();
    const tables = {
        Profession: "ID,SkillLineID\n1,171\n2,185\n3,171\n",
        SkillLine: "ID,DisplayName_lang,CategoryID\n171,Alchemy,11\n185,Cooking,7\n6,Frost,7\n999,Unlisted,11\n",
        SkillLineAbility:
            "ID,SkillLine,Spell,TrivialSkillLineRankHigh\n1,171,2330,100\n2,171,2330,100\n3,171,2259,0\n4,6,116,100\n5,185,2538,100\n6,999,2330,100\n",
        SpellMisc: "ID,SpellID,DifficultyID,SpellIconFileDataID\n999,2330,2,40\n998,2330,0,41\n997,2538,0,42\n",
    };
    const conn = {
        beginTransaction: async () => events.push("begin"),
        query: async (sql, values) => {
            if (sql.startsWith("INSERT")) {
                const table = sql.match(/INSERT INTO (\w+)/)[1];
                if (options.failInsert === table) throw new Error("Insert failed");
                inserts.set(table, JSON.parse(JSON.stringify(values[0])));
            }
            events.push(sql);
            return [{}];
        },
        commit: async () => events.push("commit"),
        rollback: async () => events.push("rollback"),
        release: () => events.push("release"),
    };
    const { checkAndUpdateProfessionDb } = loadSource("professionDataLoader", {
        "@/server/config": {
            getConfig: () => ({ professionDataLocales: Object.hasOwn(options, "locales") ? options.locales : locales }),
        },
        "@/server/Logger": {
            Logger: class {
                log() {}
                logError() {}
            },
        },
        "../database": {
            getConnection: async () => {
                events.push("connection");
                return conn;
            },
        },
        "../tableFunctions/settings": {
            getSetting: async (key) => {
                events.push(["getSetting", key]);
                const value =
                    key === "profDbLocales"
                        ? (options.installedLocales ?? JSON.stringify([...locales].sort()))
                        : options.installed;
                return { row: value ? { svalue: value } : undefined };
            },
            setSetting: async (key, value, connection) => {
                assert.equal(connection, conn);
                events.push([key, value]);
                return { isError: options.failSetting === key };
            },
        },
        "./dbcUtil": {
            dbcBranch: "wow_classic_era",
            dbcLocales: locales,
            checkAndUpdateDb: async (log, prefix, flag, update, forceUpdate) => {
                assert.equal(prefix, "profDb");
                assert.equal(flag, "professionforceupdate");
                return update(log, forceUpdate || (options.force ?? false));
            },
            getCurrentDbcBuild: async () => ({ version: "1.15.9.70576", build: 70576 }),
            getListfileIcons: async () => ({ 40: "wrong_icon", 41: "potion_icon" }),
            loadDbc: async (table, version, _columns, locale) => {
                assert.equal(version, "1.15.9.70576");
                requests.push([table, locale]);
                if (options.failLocale === locale && table === "SpellName") throw new Error("Locale download failed");
                const names =
                    locale === "deDE"
                        ? 'ID,Name_lang\n2330,"Schwacher Heiltrank"\n2538,"Verkohltes Wolfsfleisch"\n'
                        : locale === "zhTW"
                          ? 'ID,Name_lang\n2330,"初級治療藥水"\n2538,"燒烤狼肉"\n'
                          : 'ID,Name_lang\n2330,"Minor Healing Potion"\n2538,"Charred Wolf Meat"\n';
                return reader.readDBCSVtoMap(table === "SpellName" ? names : tables[table], "ID");
            },
        },
    });
    return { run: checkAndUpdateProfessionDb, requests, events, inserts };
};

test("profession imports only SkillLineIDs from Profession, join icons, filter ranks, and deduplicate names", async () => {
    const db = professionFixture();
    await db.run();
    assert.deepEqual(db.inserts.get("profession_data"), [
        [171, "Alchemy"],
        [185, "Cooking"],
    ]);
    assert.deepEqual(db.inserts.get("profession_recipe_data"), [
        [171, 2330, "potion_icon"],
        [185, 2538, ""],
    ]);
    assert.equal(db.requests.filter(([table]) => table === "Profession").length, 1);
    const names = db.inserts.get("profession_recipe_names");
    assert.equal(names.length, 6);
    assert.ok(names.some(([id, name]) => id === 2330 && name === "初級治療藥水"));
    assert.equal(db.requests.filter(([table]) => table === "SpellName").length, 11);
    assert.ok(db.events.some((event) => Array.isArray(event) && event[0] === "profDbVersion"));
    assert.deepEqual(db.events.slice(-2), ["commit", "release"]);
    assert.equal(
        db.events.some((event) => typeof event === "string" && /DELETE FROM user_/.test(event)),
        false
    );
});

test("matching builds skip downloads, while branch changes and force requests refresh", async () => {
    const current = professionFixture({ installed: "wow_classic_era:1.15.9.70576:profession" });
    await current.run();
    assert.equal(current.requests.length, 0);
    assert.equal(
        current.events.some((event) => typeof event === "string"),
        false
    );
    for (const options of [
        { installed: "wow_anniversary:1.15.9.70576:profession" },
        { installed: "wow_classic_era:1.15.9.70576:profession", force: true },
        { installed: "wow_classic_era:1.15.9.70576" },
    ]) {
        const db = professionFixture(options);
        await db.run();
        assert.ok(db.events.includes("commit"));
    }
});

test("a failed locale leaves the existing database untouched", async () => {
    const db = professionFixture({ failLocale: "zhTW" });
    await assert.rejects(db.run(), /Locale download failed/);
    assert.equal(
        db.events.some((event) => typeof event === "string"),
        false
    );
});

test("only configured profession locales are fetched, without duplicate requests", async () => {
    const db = professionFixture({ locales: ["deDE", "enUS", "deDE"] });
    await db.run();
    assert.deepEqual(
        db.requests.filter(([table]) => table === "SpellName"),
        [
            ["SpellName", "deDE"],
            ["SpellName", "enUS"],
        ]
    );
    assert.equal(db.inserts.get("profession_recipe_names").length, 4);
    assert.ok(
        db.events.some((event) => Array.isArray(event) && event[0] === "profDbLocales" && event[1] === '["deDE","enUS"]')
    );
});

test("invalid locale selections throw before update checks or downloads", async () => {
    for (const selection of [["enUS", "invalid"], ["enus"], [123], [null], [], null, {}, "enUS"]) {
        const db = professionFixture({ locales: selection });
        await assert.rejects(db.run(), /Invalid professionDataLocales/);
        assert.equal(db.requests.length, 0);
        assert.equal(db.events.length, 0);
    }
});

test("locale changes refresh a matching build, while changing only their order does not", async () => {
    const changed = professionFixture({ installed: "wow_classic_era:1.15.9.70576:profession", locales: ["deDE"] });
    await changed.run();
    assert.ok(changed.events.includes("commit"));
    const reordered = professionFixture({ installed: "wow_classic_era:1.15.9.70576:profession", locales: [...locales].reverse() });
    await reordered.run();
    assert.equal(reordered.requests.length, 0);
});

test("insert and metadata failures roll back reference data and release the connection", async () => {
    for (const options of [
        { failInsert: "profession_recipe_names" },
        { failSetting: "profDbVersion" },
        { failSetting: "profDbLocales" },
    ]) {
        const db = professionFixture(options);
        await assert.rejects(db.run());
        assert.ok(!db.events.includes("commit"));
        assert.deepEqual(db.events.slice(-2), ["rollback", "release"]);
    }
});
