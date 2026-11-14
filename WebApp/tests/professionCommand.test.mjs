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
const base = loadSource("server/discordBot/BotCommandBase.ts", {
    "../Logger": {
        Logger: class {
            logError() {}
        },
    },
});
const profession = (name, characters = [], skillLineId = 171) => ({
    skillLineId,
    skillLineName: name,
    characters,
    knownRecipeCount: 0,
    totalRecipeCount: 0,
});
const character = (name, skillLevel = 300, userId = "user1") => ({ userId, characterName: name, skillLevel });

const fixture = (rows = [], options = {}) => {
    const events = [],
        messages = [],
        publicReplies = [];
    const { ProfessionCommand } = loadSource("server/discordBot/professionCommand.ts", {
        "./BotCommandBase": base,
        "../database/tableFunctions/professions": {
            getProfessionList: async () => {
                events.push("query");
                if (options.throwDb) throw new Error("Private database error details");
                return { rows, isError: options.dbError };
            },
        },
    });
    const capture = (kind, payload) => {
        events.push(kind);
        messages.push({ ...payload, embeds: payload.embeds?.map((embed) => embed.toJSON()) });
    };
    const interaction = {
        deferred: false,
        deferReply: async (payload) => {
            events.push("defer");
            assert.equal(payload.ephemeral, true);
            if (options.failDefer) throw new Error("Interaction expired");
            interaction.deferred = true;
        },
        editReply: async (payload) => capture("edit", payload),
        followUp: async (payload) => {
            assert.equal(payload.ephemeral, true, "Every follow-up must also be private");
            capture("followUp", payload);
        },
        reply: async (payload) => publicReplies.push(payload),
    };
    const command = new ProfessionCommand();
    return { command, interaction, events, messages, publicReplies, run: () => command.execute(interaction) };
};

test("profession command defers privately, lists populated professions and sorts characters without mutating the data", async () => {
    const rows = [
        profession("Tailoring", [character("Zed", 150), character("Alice", 300)], 197),
        profession("Alchemy", [character("Bob", 225)]),
        profession("Cooking", [], 185),
    ];
    const original = structuredClone(rows);
    const bot = fixture(rows);
    assert.equal(bot.command.getPayload().name, "professions");
    await bot.run();
    assert.deepEqual(bot.events, ["defer", "query", "edit"]);
    assert.equal(bot.publicReplies.length, 0);
    const embed = bot.messages[0].embeds[0];
    assert.equal(embed.title, "Guild Professions");
    assert.deepEqual(
        embed.fields.map((field) => field.name),
        ["Alchemy", "Tailoring"]
    );
    assert.match(embed.fields[0].value, /Bob.*225/);
    assert.match(embed.fields[1].value, /Alice.*300.*\n.*Zed.*150/);
    assert.deepEqual(rows, original);
});

test("untrusted names are escaped and embed replies cannot notify mentions", async () => {
    const bot = fixture([profession("Alchemy_*", [character("@everyone*Bob*")])]);
    await bot.run();
    const payload = bot.messages[0];
    assert.equal(payload.allowedMentions.parse.length, 0);
    assert.equal(payload.embeds[0].fields[0].name, "Alchemy\\_\\*");
    assert.ok(payload.embeds[0].fields[0].value.includes("\\*Bob\\*"));
});

test("an empty reference database produces a private empty-state response", async () => {
    const bot = fixture();
    await bot.run();
    assert.match(bot.messages[0].content, /No profession data/);
    assert.equal(bot.publicReplies.length, 0);
});

test("professions without character imports produce a private empty-state response", async () => {
    const bot = fixture([profession("Alchemy")]);
    await bot.run();
    assert.match(bot.messages[0].content, /No characters have imported professions/);
    assert.equal(bot.publicReplies.length, 0);
});

test("database errors remain private and do not expose internal error details", async () => {
    for (const options of [{ dbError: true }, { throwDb: true }]) {
        const bot = fixture([], options);
        await bot.run();
        assert.deepEqual(bot.events, ["defer", "query", "edit"]);
        assert.match(bot.messages[0].content, /Could not load profession data/);
        assert.doesNotMatch(bot.messages[0].content, /Private database error/);
        assert.equal(bot.publicReplies.length, 0);
    }
});

test("a failed private deferral prevents database queries and public fallback replies", async () => {
    const bot = fixture([], { failDefer: true });
    await bot.run();
    assert.deepEqual(bot.events, ["defer"]);
    assert.equal(bot.messages.length, 0);
    assert.equal(bot.publicReplies.length, 0);
});

const assertMessageLimits = (messages) => {
    for (const message of messages) {
        let textLength = 0;
        assert.ok(message.embeds.length <= 10);
        for (const embed of message.embeds) {
            assert.ok(embed.fields.length <= 25);
            textLength += (embed.title?.length ?? 0) + (embed.description?.length ?? 0) + (embed.footer?.text.length ?? 0);
            for (const field of embed.fields) {
                assert.ok(field.name.length <= 256);
                assert.ok(field.value.length <= 1024);
                textLength += field.name.length + field.value.length;
            }
        }
        assert.ok(textLength <= 6000);
    }
};

test("large character lists split into private messages without omitting or repeating characters", async () => {
    const characters = Array.from({ length: 500 }, (_, index) => character(`Crafter${String(index).padStart(4, "0")}`));
    const bot = fixture([profession("Alchemy", characters)]);
    await bot.run();
    assert.ok(bot.messages.length > 1);
    assert.equal(bot.publicReplies.length, 0);
    assertMessageLimits(bot.messages);
    const fields = bot.messages.flatMap((message) => message.embeds.flatMap((embed) => embed.fields));
    assert.ok(fields.some((field) => field.name === "Alchemy (continued)"));
    const text = fields.map((field) => field.value).join("\n");
    for (const character of characters) {
        assert.equal(text.split(`**${character.characterName}**`).length - 1, 1);
    }
});

test("an overview with many professions respects the per-embed field limit", async () => {
    const rows = Array.from({ length: 60 }, (_, index) =>
        profession(`Profession ${index}`, [character("Alice")], index + 1)
    );
    const bot = fixture(rows);
    await bot.run();
    assert.equal(bot.messages.length, 3);
    assertMessageLimits(bot.messages);
    assert.equal(bot.messages.flatMap((message) => message.embeds[0].fields).length, 60);
    assert.equal(bot.publicReplies.length, 0);
});
