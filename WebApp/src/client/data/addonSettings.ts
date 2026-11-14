import type {
    AddonCostWeight,
    AddonItemOverride,
    AddonRollCategory,
    AddonSettings,
    ApiSetAddonSettingReq,
} from "@/shared/types";

const sameCategory = (a: AddonRollCategory, b: AddonRollCategory): boolean =>
    a.color === b.color &&
    a.ordernum === b.ordernum &&
    a.costBaseFixed === b.costBaseFixed &&
    a.costBasePercent === b.costBasePercent;

const sameWeight = (a: AddonCostWeight, b: AddonCostWeight): boolean => {
    const overrides = new Map(b.classOverrides.map((override) => [override.classId, override.mult]));
    return (
        a.default === b.default &&
        a.classOverrides.length === b.classOverrides.length &&
        a.classOverrides.every((override) => overrides.get(override.classId) === override.mult)
    );
};

const sameItem = (a: AddonItemOverride, b: AddonItemOverride): boolean => {
    const categories = new Set(b.disabledCats);
    return (
        a.weightMult === b.weightMult &&
        new Set(a.disabledCats).size === categories.size &&
        a.disabledCats.every((category) => categories.has(category))
    );
};

/** The API upserts records by identity; array positions never identify settings. */
export const getAddonSettingsChanges = (loaded: AddonSettings, current: AddonSettings): ApiSetAddonSettingReq => {
    const changes: ApiSetAddonSettingReq = {};
    if (current.startPoints !== loaded.startPoints) changes.startPoints = current.startPoints;
    if (current.endPoints !== loaded.endPoints) changes.endPoints = current.endPoints;

    const categories = new Map(loaded.rollCats.map((category) => [category.name, category]));
    const rollCats = current.rollCats.filter((category) => {
        const previous = categories.get(category.name);
        return !previous || !sameCategory(category, previous);
    });
    if (rollCats.length) changes.rollCats = rollCats;

    const weights = new Map(loaded.slotWeights.map((weight) => [weight.slot, weight]));
    const slotWeights = current.slotWeights.filter((weight) => {
        const previous = weights.get(weight.slot);
        return !previous || !sameWeight(weight, previous);
    });
    if (slotWeights.length) changes.slotWeights = slotWeights;

    const items = new Map(loaded.itemOverrides.map((item) => [item.itemId, item]));
    const itemOverrides = current.itemOverrides.filter((item) => {
        const previous = items.get(item.itemId);
        return !previous || !sameItem(item, previous);
    });
    if (itemOverrides.length) changes.itemOverrides = itemOverrides;

    return changes;
};
