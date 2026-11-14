import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { test } from "node:test";
import { runInNewContext } from "node:vm";
import { transformSync } from "esbuild";

const require = createRequire(import.meta.url);
const loadSource = (path, imports = {}, globals = {}) => {
    const source = readFileSync(new URL(`../src/${path}`, import.meta.url), "utf8");
    const { code } = transformSync(source, { loader: path.endsWith("tsx") ? "tsx" : "ts", format: "cjs", jsx: "automatic" });
    const module = { exports: {} };
    runInNewContext(code, {
        ...globals,
        module,
        exports: module.exports,
        require: (name) => {
            if (Object.hasOwn(imports, name)) return imports[name];
            if (name.endsWith(".css")) return { default: {} };
            return require(name);
        },
    });
    return module.exports;
};

test("allowed servers accepts string IDs and empty lists, but rejects numbers and mixed arrays", () => {
    const config = loadSource("server/configDynamic.ts", {
        "./database/database": {},
        "./database/tableFunctions/settings": {},
        "./Logger": { Logger: class {} },
    });
    assert.equal(config.isDynamicSettingKey("discordAllowedServer"), true);
    for (const value of [[], ["123456789012345678"], ["123", "456"]]) {
        assert.equal(config.checkValueType("discordAllowedServer", value), true);
    }
    for (const value of ["123,456", [123], ["123", 456], null]) {
        assert.equal(config.checkValueType("discordAllowedServer", value), false);
    }
    assert.equal(config.checkValueType("discordAllowedRoles", ["Admin"]), true);
    assert.equal(config.checkValueType("discordAllowedRoles", [123]), false);
});

test("comma-separated server IDs remain strings and whitespace is trimmed", () => {
    const { default: Input } = loadSource("client/components/form/StringArrayInput.tsx");
    let changed;
    const element = Input({
        label: "discordAllowedServer",
        value: ["123456789012345678", "987654321098765432"],
        onChangeKey: "discordAllowedServer",
        onChange: (key, value) => { changed = { key, value: Array.from(value) }; },
    });
    const input = element.props.children[1];
    assert.equal(input.props.value, "123456789012345678,987654321098765432");
    input.props.onChange({ target: { value: "123456789012345678, 987654321098765432" } });
    assert.deepEqual(changed, { key: "discordAllowedServer", value: ["123456789012345678", "987654321098765432"] });
    input.props.onChange({ target: { value: "" } });
    assert.deepEqual(changed.value, []);
});

const runLogin = async (options = {}) => {
    let authenticate;
    const result = { status: 200, created: [], updated: [], audits: [], eligibilityChecks: 0, responses: 0 };
    const send = (status) => () => { result.status = status; result.responses++; };
    loadSource("server/api/routes/auth.ts", {
        express: { Router: () => ({ post: (_path, handler) => { authenticate = handler; }, get() {} }) },
        "../spamCheck": { SpamCheck: class { isSpam() { return false; } } },
        "../../discordApi": {
            getUserDataFromOauthCode: async () => ({ id: options.admin ? "admin" : "user", userName: "Discord Name" }),
            getAllowedDiscordMember: async (_id, servers, roles) => {
                result.eligibilityChecks++;
                assert.deepEqual(Array.from(servers), ["123"]);
                assert.deepEqual(Array.from(roles), ["Admin"]);
                return options.member === undefined ? { allowed: true, userName: "Guild Nickname" } : options.member;
            },
        },
        "../auth": { generateLoginToken: () => "token", TOKEN_LIFETIME: 1000 },
        "../util": {
            send500Db: send(500), send401: send(401), send400: send(400), send500: send(500), send429: send(429),
            sendApiResponse: (_res, payload) => { result.payload = payload; result.responses++; },
        },
        "@/server/database/tableFunctions/users": {
            getUser: async () => ({ row: options.existing ? {} : undefined, isError: options.lookupError }),
            addUser: async (...args) => { result.created.push(args); return { isError: options.insertError, duplicate: options.duplicate }; },
            updateUser: async (...args) => { result.updated.push(args); return { isError: options.updateError }; },
        },
        "@/server/database/tableFunctions/settings": {},
        "@/server/config": { getConfig: () => ({ adminLoginId: "admin" }) },
        "@/shared/permissions": { AccPermissions: { ADMIN: 1 } },
        "@/server/database/tableFunctions/audit": { addSystemAuditEntry: async (...args) => { result.audits.push(args); } },
        "@/server/configDynamic": {
            getDynamicSetting: async (key) => ({
                value: options.missingSettings ? undefined : { discordAllowedServer: ["123"], discordAllowedRoles: ["Admin"], defaultPerms: 0 }[key],
                dbError: options.settingError,
            }),
        },
    });
    await authenticate({ body: { code: "oauth-code" } }, {});
    assert.equal(result.responses, 1);
    return result;
};

test("unknown eligible users are created with their guild name and default permissions, then logged in", async () => {
    const result = await runLogin();
    assert.equal(result.status, 200);
    assert.deepEqual(result.created, [["user", "Guild Nickname", 0]]);
    assert.equal(result.audits.length, 1);
    assert.equal(result.updated.length, 1);
    assert.equal(result.payload.loginToken, "token");
});

test("existing accounts log in without eligibility checks or account creation", async () => {
    const result = await runLogin({ existing: true, member: false });
    assert.equal(result.status, 200);
    assert.equal(result.eligibilityChecks, 0);
    assert.equal(result.created.length, 0);
    assert.equal(result.updated.length, 1);
});

test("ineligible users cannot create an account or receive a login token", async () => {
    const result = await runLogin({ member: { allowed: false } });
    assert.equal(result.status, 401);
    assert.equal(result.created.length, 0);
    assert.equal(result.updated.length, 0);
});

test("Discord and settings failures stop registration", async () => {
    for (const options of [{ member: false }, { settingError: true }, { missingSettings: true }, { lookupError: true }]) {
        const result = await runLogin(options);
        assert.equal(result.status, 500);
        assert.equal(result.created.length, 0);
        assert.equal(result.updated.length, 0);
    }
});

test("database write failures do not issue a login token", async () => {
    for (const options of [{ insertError: true }, { updateError: true }]) {
        const result = await runLogin(options);
        assert.equal(result.status, 500);
        assert.equal(result.payload, undefined);
    }
});

test("the configured admin is created with admin permissions without Discord checks", async () => {
    const result = await runLogin({ admin: true, member: false });
    assert.equal(result.status, 200);
    assert.equal(result.eligibilityChecks, 0);
    assert.deepEqual(result.created, [["admin", "Discord Name", 1]]);
});

test("a concurrent registration can log in without creating a duplicate audit entry", async () => {
    const result = await runLogin({ duplicate: true });
    assert.equal(result.status, 200);
    assert.equal(result.audits.length, 0);
    assert.equal(result.updated.length, 1);
});

const checkMember = async (responses, servers = ["123"], roles = ["Admin"]) => {
    const calls = [];
    const api = loadSource("server/discordApi.ts", {
        "./config": { getConfig: () => ({ discordBotToken: "bot-token" }) },
        "./Logger": { Logger: class { logError() {} } },
    }, {
        fetch: async (url, options) => {
            calls.push({ url, options });
            const response = responses.shift();
            if (!response) throw new Error("Unexpected request");
            return { status: response.status ?? 200, ok: !response.status || response.status === 200, json: async () => response.data };
        },
    });
    return { member: await api.getAllowedDiscordMember("user", servers, roles), calls };
};

test("membership and role names must match within an allowed server", async () => {
    const result = await checkMember([
        { status: 404 },
        { data: { roles: ["role-id"], nick: "Nickname", user: { username: "Name" } } },
        { data: [{ id: "role-id", name: "Admin" }] },
    ], ["123", "456"]);
    assert.equal(result.member.allowed, true);
    assert.equal(result.member.userName, "Nickname");
    assert.match(result.calls[1].url, /guilds\/456\/members\/user$/);
    assert.match(result.calls[2].url, /guilds\/456\/roles$/);
    assert.equal(result.calls[0].options.headers.Authorization, "Bot bot-token");

    const rejected = await checkMember([
        { data: { roles: ["other-role"], user: { username: "Name" } } },
        { data: [{ id: "role-id", name: "Admin" }] },
    ]);
    assert.equal(rejected.member.allowed, false);
});

test("empty allowlists and missing members deny access", async () => {
    for (const [servers, roles] of [[[], ["Admin"]], [["123"], []]]) {
        const result = await checkMember([], servers, roles);
        assert.equal(result.member.allowed, false);
        assert.equal(result.calls.length, 0);
    }
    assert.equal((await checkMember([{ status: 404 }])).member.allowed, false);
});

test("Discord errors fail closed and the implicit everyone role is recognized", async () => {
    assert.equal((await checkMember([{ status: 403 }])).member, false);
    assert.equal((await checkMember([
        { data: { roles: [], user: { username: "Name" } } }, { status: 500 },
    ])).member, false);
    const result = await checkMember([
        { data: { roles: [], user: { username: "Name" } } },
        { data: [{ id: "123", name: "@everyone" }] },
    ], ["123"], ["@everyone"]);
    assert.equal(result.member.allowed, true);
});
