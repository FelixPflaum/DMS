import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { runInNewContext } from "node:vm";
import { transformSync } from "esbuild";

const source = readFileSync(new URL("../src/server/database/updateSql.ts", import.meta.url), "utf8");
const { code } = transformSync(source, { loader: "ts", format: "cjs" });
const module = { exports: {} };
runInNewContext(code, { module, exports: module.exports });
const { updateDatabase } = module.exports;

const database = (initialVersion = "1") => {
    const tables =
        Number(initialVersion) >= 2
            ? [
                  "user_professions",
                  "user_profession_recipes",
                  "profession_data",
                  "profession_recipe_data",
                  "profession_recipe_names",
              ]
            : [];
    const state = { version: initialVersion, tables: new Set(tables), queries: [], failTable: undefined };
    state.query = async (sql) => {
        state.queries.push(sql);
        if (sql.startsWith("SELECT")) {
            return [state.version === undefined ? [] : [{ skey: "database_version", svalue: state.version }]];
        }
        const create = sql.match(/^CREATE TABLE (IF NOT EXISTS )?(\w+)/);
        if (create) {
            const [, ifNotExists, table] = create;
            if (state.failTable === table) throw new Error("Table creation failed");
            if (state.tables.has(table) && !ifNotExists) throw new Error("Table already exists");
            state.tables.add(table);
        } else if (sql.startsWith("UPDATE settings")) {
            const version = sql.match(/svalue='(\d+)'/)[1];
            assert.equal(state.tables.size, 5, "Advance the version only after all tables exist");
            state.version = version;
        } else {
            assert.fail(`Unexpected query: ${sql}`);
        }
        return [{}];
    };
    return state;
};

test("existing version 1 databases receive user and reference tables once", async () => {
    const db = database();
    assert.equal(await updateDatabase(db), 2);
    assert.deepEqual(
        [...db.tables],
        [
            "user_professions",
            "user_profession_recipes",
            "profession_data",
            "profession_recipe_data",
            "profession_recipe_names",
        ]
    );
    assert.equal(db.version, "2");
    db.queries.length = 0;
    assert.equal(await updateDatabase(db), 2);
    assert.equal(db.queries.length, 1, "Repeated startup should only read the version");
});

test("a partial migration retains its version and can be retried after committed DDL", async () => {
    const db = database();
    db.failTable = "user_profession_recipes";
    await assert.rejects(updateDatabase(db), /Table creation failed/);
    assert.equal(db.version, "1");
    assert.deepEqual([...db.tables], ["user_professions"]);
    db.failTable = undefined;
    assert.equal(await updateDatabase(db), 2);
    assert.equal(db.tables.size, 5);
});

test("already migrated version 2 databases do not rerun migrations", async () => {
    const db = database("2");
    assert.equal(await updateDatabase(db), 2);
    assert.equal(db.tables.size, 5);
    assert.equal(db.queries.length, 1);
});

test("failed reference table creation keeps version 1 and is retryable", async () => {
    const db = database();
    db.failTable = "profession_recipe_names";
    await assert.rejects(updateDatabase(db), /Table creation failed/);
    assert.equal(db.version, "1");
    db.failTable = undefined;
    assert.equal(await updateDatabase(db), 2);
    assert.equal(db.tables.size, 5);
});

test("newer database versions are preserved", async () => {
    const db = database("4");
    assert.equal(await updateDatabase(db), 4);
    assert.equal(db.queries.length, 1);
});

test("missing version metadata fails without changing the database", async () => {
    const db = database();
    db.version = undefined;
    await assert.rejects(updateDatabase(db), /database_version settings entry doesn't exist/);
    assert.equal(db.queries.length, 1);
});
