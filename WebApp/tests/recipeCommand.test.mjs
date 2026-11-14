import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { test } from "node:test";
import { runInNewContext } from "node:vm";
import { transformSync } from "esbuild";

const require = createRequire(import.meta.url);
const loadSource = (path, imports = {}) => {
    const source = readFileSync(new URL(`../src/${path}`, import.meta.url), "utf8");
    const { code } = transformSync(source, { loader: "ts", format: "cjs" });
    const module = { exports: {} };
    runInNewContext(code, {
        module,
        exports: module.exports,
        require: (name) => (Object.hasOwn(imports, name) ? imports[name] : require(name)),
    });
    return module.exports;
};
const plain = (value) => JSON.parse(JSON.stringify(value));
const logger = {
    Logger: class {
        log() {}
        logError() {}
    },
};
const base = loadSource("server/discordBot/BotCommandBase.ts", { "../Logger": logger });
const alias = (skillLineId, recipeSpellId, recipeSpellName) => ({
    skill_line_id: skillLineId,
    recipe_spell_id: recipeSpellId,
    recipe_spell_name: recipeSpellName,
});
const character = (name, userId = "user1") => ({ characterName: name, userId, skillLevel: 300 });
const recipe = (id, name, characters = []) => ({ recipeSpellId: id, iconName: "", names: [name], characters });

const fixture = (options = {}) => {
    const calls = [],
        messages = [];
    let rows = options.recipes ?? [];
    let names = options.names ?? [];
    const { RecipeCommand } = loadSource("server/discordBot/recipeCommand.ts", {
        "./BotCommandBase": base,
        "../database/tableFunctions/professions": {
            getProfessionRecipeNames: async (ids) => {
                calls.push(["init", plain(ids)]);
                if (options.throwInit) throw new Error("Private DB failure");
                return { rows: names, isError: options.failInit };
            },
            searchProfessionRecipes: async (skillLineId, search) => {
                calls.push(["search", skillLineId, search]);
                if (options.throwSearch) throw new Error("Private DB failure");
                return { rows, isError: options.failSearch };
            },
        },
    });
    const command = new RecipeCommand();
    const suggest = async (query, subcommand = "alchemy", focusedName = "search") => {
        let choices;
        await command.autocomplete({
            options: { getSubcommand: () => subcommand, getFocused: () => ({ name: focusedName, value: query }) },
            respond: async (value) => {
                choices = plain(value);
            },
        });
        return choices;
    };
    const run = async (search, subcommand = "alchemy") => {
        const interaction = {
            deferred: false,
            options: { getSubcommand: () => subcommand, getString: () => search },
            deferReply: async (payload) => {
                calls.push(["defer"]);
                assert.equal(payload.ephemeral, true);
                if (options.failDefer) throw new Error("Interaction expired");
                interaction.deferred = true;
            },
            editReply: async (payload) => messages.push(plain(payload)),
            followUp: async (payload) => {
                assert.equal(payload.ephemeral, true);
                messages.push(plain(payload));
            },
            reply: async () => assert.fail("A submitted recipe search must never send a public fallback reply"),
        };
        await command.execute(interaction);
    };
    return {
        command,
        calls,
        messages,
        suggest,
        run,
        setNames: (value) => {
            names = value;
        },
        setRecipes: (value) => {
            rows = value;
        },
    };
};

test("all eight enabled professions have a required autocomplete search option", () => {
    const bot = fixture();
    const payload = bot.command.getPayload();
    assert.equal(payload.name, "recipes");
    assert.deepEqual(
        payload.options.map((option) => option.name),
        ["alchemy", "blacksmithing", "cooking", "enchanting", "engineering", "leatherworking", "mining", "tailoring"]
    );
    for (const subcommand of payload.options) {
        assert.equal(subcommand.type, 1);
        const [option] = subcommand.options;
        assert.equal(option.name, "search");
        assert.equal(option.required, true);
        assert.equal(option.autocomplete, true);
        assert.equal(option.max_length, 100);
    }
});

test("startup loads the cache once and autocomplete does not query the database", async () => {
    const bot = fixture({ names: [alias(171, 2330, "Minor Healing Potion")] });
    assert.deepEqual(await bot.suggest("healing"), []);
    assert.equal(await bot.command.init(), true);
    assert.deepEqual(bot.calls, [["init", [171, 164, 185, 333, 202, 165, 186, 197]]]);
    bot.setNames([]);
    assert.equal((await bot.suggest("HEALING"))[0].value, "2330");
    assert.equal((await bot.suggest("2330"))[0].value, "2330");
    assert.equal(bot.calls.length, 1);
});

test("autocomplete matches localized aliases, deduplicates spell IDs, and stays within the selected profession", async () => {
    const bot = fixture({
        names: [
            alias(171, 2330, "Minor Healing Potion"),
            alias(171, 2330, "Schwacher Heiltrank"),
            alias(171, 2330, "Schwacher Heiltrank"),
            alias(333, 777, "Healing Enchantment"),
        ],
    });
    await bot.command.init();
    assert.deepEqual(await bot.suggest("Heiltrank"), [{ name: "Schwacher Heiltrank (2330)", value: "2330" }]);
    assert.equal((await bot.suggest(""))[0].value, "2330");
    assert.equal((await bot.suggest("Healing", "enchanting"))[0].value, "777");
    assert.deepEqual(await bot.suggest("Healing", "tailoring"), []);
    assert.deepEqual(await bot.suggest("Healing", "unknown"), []);
    assert.deepEqual(await bot.suggest("Healing", "alchemy", "other"), []);
});

test("autocomplete limits choices to 25, caps labels at 100 and prioritizes exact/prefix matches", async () => {
    const bot = fixture({
        names: [
            ...Array.from({ length: 40 }, (_, index) => alias(171, 1000 + index, `A healing potion ${index}`)),
            alias(171, 1, "Healing"),
            alias(171, 2, "Healing Potion"),
            alias(171, 3, "Healing " + "Very Long ".repeat(20)),
        ],
    });
    await bot.command.init();
    const choices = await bot.suggest("healing");
    assert.equal(choices.length, 25);
    assert.equal(choices[0].value, "1");
    assert.equal(choices[1].value, "2");
    assert.ok(choices.every((choice) => choice.name.length <= 100 && choice.value.length <= 100));
    assert.ok(choices.every((choice) => choice.name.endsWith(` (${choice.value})`)));
    assert.equal(new Set(choices.map((choice) => choice.value)).size, 25);
});

test("failed cache initialization is explicit and cannot produce fabricated suggestions", async () => {
    for (const options of [{ failInit: true }, { throwInit: true }]) {
        const bot = fixture(options);
        assert.equal(await bot.command.init(), false);
        assert.deepEqual(await bot.suggest("healing"), []);
    }
});

test("submitted searches defer privately, pass profession and query to the DB, and use fresh learners", async () => {
    const bot = fixture({ names: [alias(197, 100, "Linen Robe")] });
    await bot.command.init();
    bot.setRecipes([recipe(100, "Linen Robe", [character("Zed"), character("Alice")])]);
    await bot.run("  Linen  ", "tailoring");
    assert.deepEqual(bot.calls.slice(-2), [["defer"], ["search", 197, "Linen"]]);
    assert.match(bot.messages[0].content, /Linen Robe/);
    assert.match(bot.messages[0].content, /- Alice\n- Zed/);
    assert.deepEqual(bot.messages[0].allowedMentions, { parse: [] });
    bot.setRecipes([recipe(100, "Linen Robe", [character("NewCrafter")])]);
    await bot.run("100", "tailoring");
    assert.match(bot.messages.at(-1).content, /NewCrafter/);
});

test("free-text submissions return at most 10 recipes and label recipes with no known characters", async () => {
    const bot = fixture({ recipes: Array.from({ length: 12 }, (_, index) => recipe(index + 1, `Potion ${index}`)) });
    await bot.run("potion");
    const text = bot.messages.map((message) => message.content).join("\n");
    assert.equal((text.match(/\(spell /g) ?? []).length, 10);
    assert.doesNotMatch(text, /\*\*Potion 10\*\*/);
    assert.match(text, /No known characters/);
});

test("invalid submitted queries never query recipes, and empty results have a clear response", async () => {
    for (const [query, subcommand] of [
        [" ", "alchemy"],
        ["x".repeat(101), "alchemy"],
        ["healing", "unknown"],
    ]) {
        const bot = fixture();
        await bot.run(query, subcommand);
        assert.equal(bot.calls.filter(([kind]) => kind === "search").length, 0);
        assert.match(bot.messages[0].content, /Choose a profession/);
    }
    const bot = fixture();
    await bot.run("missing");
    assert.match(bot.messages[0].content, /No matching recipes/);
});

test("database failures are private, and failed deferrals prevent any query", async () => {
    for (const options of [{ failSearch: true }, { throwSearch: true }]) {
        const bot = fixture(options);
        await bot.run("healing");
        assert.match(bot.messages[0].content, /Could not search recipes/);
        assert.doesNotMatch(bot.messages[0].content, /Private DB failure/);
    }
    const bot = fixture({ failDefer: true });
    await bot.run("healing");
    assert.deepEqual(bot.calls, [["defer"]]);
    assert.equal(bot.messages.length, 0);
});

test("large results split into private messages without dropping character lines", async () => {
    const characters = Array.from({ length: 500 }, (_, index) => character(`Crafter${String(index).padStart(4, "0")}`));
    const bot = fixture({ recipes: [recipe(1, "Potion", characters)] });
    await bot.run("potion");
    assert.ok(bot.messages.length > 1);
    assert.ok(bot.messages.every((message) => message.content.length <= 2000));
    const text = bot.messages.map((message) => message.content).join("\n");
    for (const character of characters)
        assert.equal(
            text.split(`- ${character.characterName}\n`).length - 1 + Number(text.endsWith(`- ${character.characterName}`)),
            1
        );
});

test("recipe database search scopes literal substring matching and loads only matching recipe learners", async () => {
    const calls = [];
    const db = loadSource("server/database/tableFunctions/professions.ts", {
        "@/server/Logger": logger,
        "../database": {
            querySelect: async (sql, values) => {
                calls.push([sql, plain(values)]);
                if (sql.includes("SELECT recipes.*"))
                    return { rows: [{ skill_line_id: 171, recipe_spell_id: 2330, recipe_spell_icon_name: "potion" }] };
                if (sql.includes("SELECT recipe_spell_id, recipe_spell_name"))
                    return { rows: [{ recipe_spell_id: 2330, recipe_spell_name: "100%_Healing!" }] };
                return { rows: [{ recipe_spell_id: 2330, user_id: "user1", character_name: "Alice", skill_level: 300 }] };
            },
        },
    });
    const result = await db.searchProfessionRecipes(171, "100%_Healing!");
    assert.match(calls[0][0], /recipes.skill_line_id=\?/);
    assert.match(calls[0][0], /EXISTS/);
    assert.match(calls[0][0], /LIMIT 10/);
    assert.deepEqual(calls[0][1], [171, "%100!%!_healing!!%"]);
    assert.deepEqual(calls[1][1], [[2330]]);
    assert.deepEqual(calls[2][1], [171, [2330]]);
    assert.deepEqual(plain(result.rows), [
        { recipeSpellId: 2330, iconName: "potion", names: ["100%_Healing!"], characters: [character("Alice")] },
    ]);
});

test("selected spell IDs are validated against the selected profession, with no alias-query wildcard interpretation", async () => {
    const calls = [];
    const db = loadSource("server/database/tableFunctions/professions.ts", {
        "@/server/Logger": logger,
        "../database": {
            querySelect: async (sql, values) => {
                calls.push([sql, plain(values)]);
                return { rows: [] };
            },
        },
    });
    assert.deepEqual(plain(await db.searchProfessionRecipes(333, "2330")), { rows: [] });
    assert.match(calls[0][0], /recipes.skill_line_id=\? AND recipes.recipe_spell_id=\?/);
    assert.deepEqual(calls[0][1], [333, 2330]);
    assert.equal(calls.length, 1);
    await db.searchProfessionRecipes(333, " ");
    assert.equal(calls.length, 1);
});

test("cache names query is scoped to the configured profession IDs and handles an empty list without querying", async () => {
    const calls = [];
    const db = loadSource("server/database/tableFunctions/professions.ts", {
        "@/server/Logger": logger,
        "../database": {
            querySelect: async (sql, values) => {
                calls.push([sql, plain(values)]);
                return { rows: [] };
            },
        },
    });
    await db.getProfessionRecipeNames([]);
    assert.equal(calls.length, 0);
    await db.getProfessionRecipeNames([171, 333]);
    assert.match(calls[0][0], /recipes.skill_line_id IN \(\?\)/);
    assert.deepEqual(calls[0][1], [[171, 333]]);
});

test("the bot dispatcher routes autocomplete and submitted commands to their respective handlers", async () => {
    let client;
    const handlers = new Map();
    const calls = [];
    class Client {
        constructor() {
            client = this;
        }
        on(event, callback) {
            handlers.set(event, callback);
        }
        isReady() {
            return false;
        }
    }
    const { Discordbot } = loadSource("server/discordBot/Discordbot.ts", {
        "../Logger": logger,
        "discord.js": { Client, GatewayIntentBits: { Guilds: 1, GuildVoiceStates: 2 } },
    });
    const bot = new Discordbot("unused-test-token");
    bot.registerCommand({
        command: "recipes",
        autocomplete: async () => calls.push("autocomplete"),
        execute: async () => calls.push("execute"),
    });
    const dispatch = handlers.get("interactionCreate");
    await dispatch({ commandName: "recipes", isChatInputCommand: () => false, isAutocomplete: () => true });
    await dispatch({ commandName: "recipes", isChatInputCommand: () => true, isAutocomplete: () => false });
    let empty;
    await dispatch({
        commandName: "unknown",
        isChatInputCommand: () => false,
        isAutocomplete: () => true,
        respond: async (value) => {
            empty = plain(value);
        },
    });
    assert.deepEqual(calls, ["autocomplete", "execute"]);
    assert.deepEqual(empty, []);
    assert.ok(client);
});

test("server startup initializes the recipe cache before registering or connecting the bot", async () => {
    const events = [];
    let releaseCache;
    const cacheReady = new Promise((resolve) => {
        releaseCache = resolve;
    });
    const fakeServer = { on() {}, setTimeout() {}, listen() {} };
    loadSource("server/server.ts", {
        http: { createServer: () => fakeServer },
        "./api/api.ts": {},
        "./Logger.ts": logger,
        "./database/database.ts": { checkDb: async () => true },
        "./config.ts": { getConfig: () => ({}) },
        "./configDynamic.ts": { initSettings: async () => true },
        "./pointRules/decay.ts": { startDecayCheck() {} },
        "./discordBot/professionCommand.ts": {
            ProfessionCommand: class {
                command = "professions";
            },
        },
        "./discordBot/recipeCommand.ts": {
            RecipeCommand: class {
                command = "recipes";
                async init() {
                    events.push("cache");
                    await cacheReady;
                    events.push("cacheReady");
                    return true;
                }
            },
        },
        "./discordBot/Discordbot.ts": {
            Discordbot: class {
                registerCommand(command) {
                    events.push(command.command);
                }
                connect() {
                    events.push("connect");
                }
            },
        },
    });
    await new Promise(setImmediate);
    assert.deepEqual(events, ["cache"]);
    releaseCache();
    await new Promise(setImmediate);
    assert.deepEqual(events, ["cache", "cacheReady", "professions", "recipes", "connect"]);
});
