import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { test } from "node:test";
import { runInNewContext } from "node:vm";
import { transformSync } from "esbuild";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";

const require = createRequire(import.meta.url);

// Compile the actual source without a browser or additional test dependencies.
const loadSource = (path, imports = {}) => {
    const source = readFileSync(new URL(`../src/${path}`, import.meta.url), "utf8");
    const { code } = transformSync(source, { loader: path.endsWith("tsx") ? "tsx" : "ts", format: "cjs", jsx: "automatic" });
    const module = { exports: {} };
    runInNewContext(code, {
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

const settingsData = loadSource("client/data/addonSettings.ts");
const changes = (loaded, current) => JSON.parse(JSON.stringify(settingsData.getAddonSettingsChanges(loaded, current)));
const permissions = loadSource("shared/permissions.ts");
const wow = loadSource("shared/wow.ts");

const fixture = () => ({
    startPoints: 10,
    endPoints: 20,
    rollCats: [
        { name: "Offspec", color: "00ff00", ordernum: 20, costBaseFixed: 0, costBasePercent: 10 },
        { name: "Mainspec", color: "ff0000", ordernum: 5, costBaseFixed: 10, costBasePercent: 50 },
    ],
    slotWeights: [
        {
            slot: 17,
            default: 2,
            classOverrides: [
                { classId: 1, mult: 3 },
                { classId: 8, mult: 4 },
            ],
        },
        { slot: 1, default: 1, classOverrides: [] },
    ],
    itemOverrides: [
        { itemId: 200, weightMult: 3, disabledCats: ["Mainspec", "Offspec"] },
        { itemId: 100, weightMult: 1, disabledCats: [] },
    ],
});

test("reordering any settings array does not produce changes or mutate the saved data", () => {
    const loaded = fixture();
    const original = structuredClone(loaded);
    const current = structuredClone(loaded);
    current.rollCats.reverse();
    current.slotWeights.reverse();
    current.slotWeights.find((weight) => weight.slot === 17).classOverrides.reverse();
    current.itemOverrides.reverse();
    current.itemOverrides.find((item) => item.itemId === 200).disabledCats.reverse();
    assert.deepEqual(changes(loaded, current), {});
    assert.deepEqual(loaded, original);
});

test("point changes to zero are included", () => {
    const loaded = fixture();
    assert.deepEqual(changes(loaded, { ...loaded, startPoints: 0, endPoints: 0 }), { startPoints: 0, endPoints: 0 });
});

test("category order is editable independently of array position", () => {
    const loaded = fixture();
    const current = structuredClone(loaded);
    current.rollCats.reverse();
    current.rollCats.find((category) => category.name === "Offspec").ordernum = 1;
    assert.deepEqual(changes(loaded, current), { rollCats: [{ ...loaded.rollCats[0], ordernum: 1 }] });
});

test("changed class overrides are associated with their slot and class IDs", () => {
    const loaded = fixture();
    const current = structuredClone(loaded);
    current.slotWeights.reverse();
    const weight = current.slotWeights.find((entry) => entry.slot === 17);
    weight.classOverrides.reverse();
    weight.classOverrides.find((entry) => entry.classId === 1).mult = 0;
    assert.deepEqual(changes(loaded, current), { slotWeights: [weight] });
});

test("removing all class overrides sends the empty replacement list", () => {
    const loaded = fixture();
    const current = structuredClone(loaded);
    current.slotWeights.find((weight) => weight.slot === 17).classOverrides = [];
    assert.deepEqual(changes(loaded, current), { slotWeights: [{ slot: 17, default: 2, classOverrides: [] }] });
});

test("disabled categories compare as sets and clearing them is saved", () => {
    const loaded = fixture();
    const current = structuredClone(loaded);
    current.itemOverrides[0].disabledCats.push("Mainspec");
    assert.deepEqual(changes(loaded, current), {});
    current.itemOverrides[0].disabledCats = [];
    assert.deepEqual(changes(loaded, current), { itemOverrides: [{ ...loaded.itemOverrides[0], disabledCats: [] }] });
});

test("new records are sent without including unchanged records", () => {
    const loaded = fixture();
    const current = structuredClone(loaded);
    const category = { name: "New", color: "ffffff", ordernum: 0, costBaseFixed: 0, costBasePercent: 0 };
    const weight = { slot: 0, default: 0, classOverrides: [] };
    const item = { itemId: 300, weightMult: 0, disabledCats: [] };
    current.rollCats.push(category);
    current.slotWeights.push(weight);
    current.itemOverrides.push(item);
    assert.deepEqual(changes(loaded, current), { rollCats: [category], slotWeights: [weight], itemOverrides: [item] });
});

const renderPage = (permissionMask) => {
    const settings = fixture();
    let stateIndex = 0;
    const { default: Page } = loadSource("client/pages/addonsettings.tsx", {
        react: {
            ...React,
            useState: (initial) => React.useState(stateIndex++ < 2 ? settings : initial),
        },
        "@/shared/permissions": permissions,
        "@/shared/wow": wow,
        "../AuthProvider": {
            useAuthContext: () => ({
                hasPermission: (permission) =>
                    (permissionMask & permissions.AccPermissions.ADMIN) !== 0 ||
                    (permissionMask & permission) === permission,
            }),
        },
        "../LoadOverlayProvider": { useLoadOverlayCtx: () => ({}) },
        "../components/toaster/Toaster": { useToaster: () => ({}) },
        "../data/addonSettings": settingsData,
        "../serverApi": {},
    });
    return renderToStaticMarkup(React.createElement(Page));
};

test("accounts without view permission cannot see the page, even with edit permission", () => {
    for (const mask of [0, permissions.AccPermissions.ADDON_SETTINGS_EDIT]) {
        const html = renderPage(mask);
        assert.match(html, /do not have permission/);
        assert.doesNotMatch(html, /<form|Mainspec|Item 200/);
    }
});

test("view-only accounts see disabled settings and no edit actions", () => {
    const html = renderPage(permissions.AccPermissions.ADDON_SETTINGS_VIEW);
    assert.match(html, /view-only access/);
    assert.match(html, /<fieldset[^>]*disabled=""/);
    assert.doesNotMatch(html, /<button|Add Category|Add Slot Weight|Add Item Override|Add class override/);
    assert.ok(html.indexOf("<legend>Mainspec</legend>") < html.indexOf("<legend>Offspec</legend>"));
});

test("editors and admins see enabled settings with edit actions", () => {
    for (const mask of [
        permissions.AccPermissions.ADDON_SETTINGS_VIEW | permissions.AccPermissions.ADDON_SETTINGS_EDIT,
        permissions.AccPermissions.ADMIN,
    ]) {
        const html = renderPage(mask);
        assert.doesNotMatch(html, /<fieldset[^>]*disabled|view-only access/);
        assert.match(html, />Save<\/button>/);
        assert.match(html, /Add Category/);
        assert.match(html, /Add Slot Weight/);
        assert.match(html, /Add Item Override/);
    }
});

test("invalid API input returns HTTP 400", () => {
    const { send400 } = loadSource("server/api/util.ts");
    let status;
    let body;
    send400(
        {
            status: (value) => {
                status = value;
                return {
                    send: (value) => {
                        body = value;
                    },
                };
            },
        },
        "Invalid addon setting."
    );
    assert.equal(status, 400);
    assert.equal(body.error, "Invalid addon setting.");
});

const addonSettingsPost = () => {
    let savedCategory;
    const connection = {
        beginTransaction: async () => {},
        commit: async () => {},
        rollback: async () => {},
        release: () => {},
    };
    const { addonSettingsRouter } = loadSource("server/api/routes/addonSettings.ts", {
        "../auth": {
            getAuthFromRequest: async () => ({ validLogin: true, hasPermission: () => true, user: {} }),
        },
        "../util": loadSource("server/api/util.ts"),
        "@/shared/permissions": permissions,
        "@/shared/wow": wow,
        "@/server/database/tableFunctions/audit": { addAuditEntry: async () => {} },
        "@/server/database/database": { getConnection: async () => connection },
        "@/server/database/tableFunctions/addonSettings": {
            setAddonRollCategory: async (category) => {
                savedCategory = category;
                return {};
            },
        },
        "@/server/Logger": {
            Logger: class {
                logError() {}
            },
        },
    });
    const handler = addonSettingsRouter.stack.find((layer) => layer.route?.methods.post).route.stack[0].handle;
    return async (body) => {
        let status = 200;
        let response;
        const res = {
            status: (value) => {
                status = value;
                return res;
            },
            send: (value) => {
                response = value;
            },
        };
        await handler({ body }, res);
        return { status, response, savedCategory };
    };
};

test("the addon settings API rejects missing or invalid category order numbers", async () => {
    for (const ordernum of [undefined, null, "1", NaN, Infinity, -1, 1.5, 0x100000000]) {
        const post = addonSettingsPost();
        const result = await post({ rollCats: [{ ...fixture().rollCats[0], ordernum }] });
        assert.equal(result.status, 400, `ordernum: ${ordernum}`);
        assert.match(result.response.error, /rollCats/);
        assert.equal(result.savedCategory, undefined);
    }
});

test("the addon settings API accepts the unsigned category order boundaries", async () => {
    for (const ordernum of [0, 0xffffffff]) {
        const post = addonSettingsPost();
        const result = await post({ rollCats: [{ ...fixture().rollCats[0], ordernum }] });
        assert.equal(result.status, 200);
        assert.equal(result.savedCategory.ordernum, ordernum);
    }
});
