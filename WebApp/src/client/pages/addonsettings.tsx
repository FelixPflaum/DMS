import type { FormEventHandler, InputHTMLAttributes } from "react";
import { useEffect, useId, useState } from "react";
import { AccPermissions } from "@/shared/permissions";
import type {
    AddonCostWeight,
    AddonItemOverride,
    AddonRollCategory,
    AddonRollType,
    AddonSettings,
    ApiAddonSettingRes,
    ApiSetAddonSettingReq,
} from "@/shared/types";
import type { ClassId, InventoryType } from "@/shared/wow";
import { classData, inventoryTypeNames } from "@/shared/wow";
import { useAuthContext } from "../AuthProvider";
import { useLoadOverlayCtx } from "../LoadOverlayProvider";
import { useToaster } from "../components/toaster/Toaster";
import { apiGet, apiPost } from "../serverApi";
import formStyles from "../components/form/form.module.css";
import settingsStyles from "../styles/pageSettings.module.css";
import styles from "../styles/pageAddonSettings.module.css";
import { strings } from "@/shared/strings";
import Tablel from "../components/table/Tablel";
import type { ColumnDef } from "../components/table/Tablel";
import { isItemDataLoaded, loadItemData } from "../data/itemStorage";
import ItemIconLink from "../components/item/ItemIconLink";

// TODO: Clean up this mess (TODO for good conscience)
// TODO: Tables reorder while typing in input fields. Focused input remains on the same row. Remove live sort while an input is edited.

const rolltypeOptions: { display: string; value: AddonRollType }[] = [
    { value: "roll", display: "Roll" },
    { value: "points", display: strings.points },
    { value: "rollAndPoints", display: "Roll and " + strings.points },
];

const sameCategory = (a: AddonRollCategory, b: AddonRollCategory): boolean =>
    a.color === b.color &&
    a.ordernum === b.ordernum &&
    a.costBaseFixed === b.costBaseFixed &&
    a.costBasePercent === b.costBasePercent &&
    a.minPointsNeeded === b.minPointsNeeded &&
    a.isNeedRoll === b.isNeedRoll &&
    a.rollType === b.rollType &&
    a.noCompCostBaseFixed === b.noCompCostBaseFixed &&
    a.noCompCostBasePercent === b.noCompCostBasePercent;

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

const addonSettingsHaveChanges = (loaded: AddonSettings, current: AddonSettings): boolean => {
    if (current.startPoints !== loaded.startPoints) return true;
    if (current.endPoints !== loaded.endPoints) return true;

    if (loaded.rollCats.length !== current.rollCats.length) return true;
    const categories = new Map(loaded.rollCats.map((category) => [category.name, category]));
    for (const category of current.rollCats) {
        const previous = categories.get(category.name);
        if (!previous || !sameCategory(category, previous)) return true;
    }

    if (loaded.slotWeights.length !== current.slotWeights.length) return true;
    const weights = new Map(loaded.slotWeights.map((weight) => [weight.slot, weight]));
    for (const weight of current.slotWeights) {
        const previous = weights.get(weight.slot);
        if (!previous || !sameWeight(weight, previous)) return true;
    }

    if (loaded.itemOverrides.length !== current.itemOverrides.length) return true;
    const items = new Map(loaded.itemOverrides.map((item) => [item.itemId, item]));
    for (const item of current.itemOverrides) {
        const previous = items.get(item.itemId);
        if (!previous || !sameItem(item, previous)) return true;
    }

    return false;
};

type SettingInputProps = Omit<InputHTMLAttributes<HTMLInputElement>, "onChange" | "className"> & {
    label: string;
    changed?: boolean;
    onChange: (value: string) => void;
};

const SettingInput = ({ label, changed, onChange, ...props }: SettingInputProps): JSX.Element => {
    const id = useId();
    return (
        <div className={styles.field}>
            {label ? <label htmlFor={id}>{label}</label> : null}
            <input
                {...props}
                id={id}
                className={`${formStyles.input} ${changed ? settingsStyles.changedInput : ""}`}
                onChange={(event) => onChange(event.currentTarget.value)}
            />
        </div>
    );
};

const NumberSetting = ({
    value,
    onChange,
    ...props
}: {
    label: string;
    value: number;
    changed?: boolean;
    min?: number;
    max?: number;
    onChange: (value: number) => void;
}): JSX.Element => (
    <SettingInput
        {...props}
        type="number"
        step={1}
        required
        value={Number.isFinite(value) ? value : ""}
        onChange={(value) => onChange(value === "" ? NaN : Number(value))}
    />
);

type TableSettingInputProps = Omit<InputHTMLAttributes<HTMLInputElement>, "onChange"> & {
    changed?: boolean;
    onChange: (value: string) => void;
};

const TableSettingInput = ({ changed, onChange, ...props }: TableSettingInputProps): JSX.Element => {
    const id = useId();
    return (
        <input
            {...props}
            id={id}
            className={`${styles.tableInput} ${changed ? settingsStyles.changedInput : ""} ${props.className ? props.className : ""}`}
            onChange={(event) => onChange(event.currentTarget.value)}
        />
    );
};

const TableNumberSetting = ({
    value,
    onChange,
    ...props
}: {
    value: number;
    changed?: boolean;
    min?: number;
    max?: number;
    className?: string;
    onChange: (value: number) => void;
}): JSX.Element => (
    <TableSettingInput
        {...props}
        type="number"
        step={1}
        required
        value={Number.isFinite(value) ? value : ""}
        onChange={(value) => onChange(value === "" ? NaN : Number(value))}
    />
);

const TableCheckboxInput = ({
    checked,
    changed,
    onChange,
}: {
    checked: boolean;
    changed?: boolean;
    onChange: (checekd: boolean) => void;
}): JSX.Element => {
    const id = useId();
    return (
        <input
            type="checkbox"
            id={id}
            checked={checked}
            className={`${styles.tableInput} ${changed ? settingsStyles.changedInput : ""}`}
            onChange={(event) => onChange(event.currentTarget.checked)}
        />
    );
};

const TableSelectInput = <T,>({
    value,
    options,
    changed,
    onChange,
    className,
}: {
    value: string;
    options: { display: string; value: T }[];
    changed?: boolean;
    className?: string;
    onChange: (value: T) => void;
}): JSX.Element => {
    const id = useId();
    return (
        <select
            id={id}
            value={value}
            className={`${styles.tableInput} ${changed ? settingsStyles.changedInput : ""} ${className ?? ""}`}
            onChange={(event) => onChange(event.currentTarget.value as T)}
        >
            {options.map((v) => (
                <option key={v.value as string} value={v.value as string}>
                    {v.display}
                </option>
            ))}
        </select>
    );
};

type RollCatTableEntry = AddonRollCategory & { orig?: AddonRollCategory };

const getRollCatColDefs = (
    onChange: (catName: string, changes: Partial<Omit<AddonRollCategory, "name">>) => void,
    onDelete: (catName: string) => void
) => {
    const rollCategoryColDefs: ColumnDef<RollCatTableEntry>[] = [
        { name: "Name", dataKey: "name", canSort: true },
        {
            name: "Order",
            dataKey: "ordernum",
            canSort: true,
            defaultSort: "asc",
            render: (category) => {
                return (
                    <TableNumberSetting
                        value={category.ordernum}
                        min={0}
                        max={0xffffffff}
                        changed={category.ordernum !== category.orig?.ordernum}
                        onChange={(ordernum) => onChange(category.name, { ordernum })}
                    />
                );
            },
        },
        {
            name: "Color",
            dataKey: "color",
            render: (category) => {
                return (
                    <TableSettingInput
                        type="color"
                        value={`#${category.color}`}
                        changed={category.color !== category.orig?.color}
                        onChange={(color) => onChange(category.name, { color: color.slice(1) })}
                    />
                );
            },
        },
        {
            name: "Flat base cost",
            dataKey: "costBaseFixed",
            render: (category) => {
                return (
                    <TableNumberSetting
                        value={category.costBaseFixed}
                        min={0}
                        max={65535}
                        changed={category.costBaseFixed !== category.orig?.costBaseFixed}
                        onChange={(costBaseFixed) => onChange(category.name, { costBaseFixed })}
                    />
                );
            },
        },
        {
            name: "Percent base cost (%)",
            dataKey: "costBasePercent",
            render: (category) => {
                return (
                    <TableNumberSetting
                        value={category.costBasePercent}
                        min={0}
                        max={255}
                        changed={category.costBasePercent !== category.orig?.costBasePercent}
                        onChange={(costBasePercent) => onChange(category.name, { costBasePercent })}
                    />
                );
            },
        },
        {
            name: "No Competition Flat",
            dataKey: "noCompCostBaseFixed",
            render: (category) => {
                return (
                    <TableNumberSetting
                        value={category.noCompCostBaseFixed}
                        min={0}
                        max={65535}
                        changed={category.noCompCostBaseFixed !== category.orig?.noCompCostBaseFixed}
                        onChange={(noCompCostBaseFixed) => onChange(category.name, { noCompCostBaseFixed })}
                    />
                );
            },
        },
        {
            name: "No Competition Percent (%)",
            dataKey: "noCompCostBasePercent",
            render: (category) => {
                return (
                    <TableNumberSetting
                        value={category.noCompCostBasePercent}
                        min={0}
                        max={255}
                        changed={category.noCompCostBasePercent !== category.orig?.noCompCostBasePercent}
                        onChange={(noCompCostBasePercent) => onChange(category.name, { noCompCostBasePercent })}
                    />
                );
            },
        },
        {
            name: `Min. ${strings.points.toLowerCase()} needed`,
            dataKey: "minPointsNeeded",
            render: (category) => {
                return (
                    <TableNumberSetting
                        value={category.minPointsNeeded}
                        min={0}
                        max={999}
                        changed={category.minPointsNeeded !== category.orig?.minPointsNeeded}
                        onChange={(minPointsNeeded) => onChange(category.name, { minPointsNeeded })}
                    />
                );
            },
        },
        {
            name: "Roll Type",
            dataKey: "rollType",
            render: (category) => {
                return (
                    <TableSelectInput
                        value={category.rollType}
                        options={rolltypeOptions}
                        changed={category.rollType !== category.orig?.rollType}
                        onChange={(rollType) => onChange(category.name, { rollType })}
                    />
                );
            },
        },
        {
            name: "Need Roll",
            dataKey: "isNeedRoll",
            render: (category) => {
                return (
                    <TableCheckboxInput
                        checked={category.isNeedRoll}
                        changed={category.isNeedRoll !== category.orig?.isNeedRoll}
                        onChange={(isNeedRoll) => onChange(category.name, { isNeedRoll })}
                    />
                );
            },
        },
        {
            name: "",
            dataKey: "name",
            render: (category) => (
                <button type="button" className="button" onClick={() => onDelete(category.name)}>
                    Remove
                </button>
            ),
        },
    ];
    return rollCategoryColDefs;
};

type CostWeightTableEntry = AddonCostWeight & { orig?: AddonCostWeight; name: string };

const getSlotWeightColDefs = (
    onUpdate: (slot: number, changes: Partial<Omit<AddonCostWeight, "slot">>) => void,
    onDelete: (slot: number) => void,
    canEdit: boolean
) => {
    const weightColDefs: ColumnDef<CostWeightTableEntry>[] = [
        { name: "Type", dataKey: "slot", canSort: true },
        { name: "Name", dataKey: "name", canSort: true },
        {
            name: "Default multiplier (%)",
            dataKey: "default",
            canSort: true,
            defaultSort: "asc",
            render: (weight) => {
                return (
                    <TableNumberSetting
                        value={weight.default}
                        min={0}
                        max={255}
                        changed={weight.default !== weight.orig?.default}
                        onChange={(value) => onUpdate(weight.slot, { default: value })}
                    />
                );
            },
        },
        {
            name: "Class Overrides",
            dataKey: "classOverrides",
            render: (weight) => {
                const availableClasses = Object.entries(classData).filter(
                    ([classId]) => !weight.classOverrides.some((override) => override.classId === Number(classId))
                );
                availableClasses.unshift(["", { name: "Select Class", rgbhex: "" }]);
                return (
                    <>
                        {[...weight.classOverrides]
                            .sort((a, b) => a.classId - b.classId)
                            .map((override) => (
                                <div key={override.classId} className={styles.overrideRow}>
                                    <label>
                                        <span className={styles.classOverrideLabel}>
                                            {classData[override.classId as ClassId]?.name
                                                ? classData[override.classId as ClassId]?.name + " (%)"
                                                : `Class ${override.classId} (%)`}
                                        </span>
                                        <TableNumberSetting
                                            className={styles.classOverrideLabel}
                                            value={override.mult}
                                            min={0}
                                            max={255}
                                            changed={
                                                override.mult !==
                                                weight.orig?.classOverrides.find(
                                                    (entry) => entry.classId === override.classId
                                                )?.mult
                                            }
                                            onChange={(mult) =>
                                                onUpdate(weight.slot, {
                                                    classOverrides: weight.classOverrides.map((entry) =>
                                                        entry.classId === override.classId ? { ...entry, mult } : entry
                                                    ),
                                                })
                                            }
                                        />
                                    </label>
                                    {canEdit && (
                                        <button
                                            type="button"
                                            className="button"
                                            onClick={() =>
                                                onUpdate(weight.slot, {
                                                    classOverrides: weight.classOverrides.filter(
                                                        (entry) => entry.classId !== override.classId
                                                    ),
                                                })
                                            }
                                        >
                                            Remove
                                        </button>
                                    )}
                                </div>
                            ))}
                        {canEdit && availableClasses.length > 0 && (
                            <label>
                                <span className={styles.classOverrideAddLabel}>Add Class</span>
                                <TableSelectInput
                                    className={styles.classOverrideLabel}
                                    value=""
                                    options={availableClasses.map(([classId, data]) => ({
                                        display: data.name,
                                        value: classId,
                                    }))}
                                    onChange={(value) =>
                                        onUpdate(weight.slot, {
                                            classOverrides: [
                                                ...weight.classOverrides,
                                                {
                                                    classId: Number(value),
                                                    mult: weight.default,
                                                },
                                            ],
                                        })
                                    }
                                />
                            </label>
                        )}
                    </>
                );
            },
        },
        {
            name: "",
            dataKey: "slot",
            render: (weight) => (
                <button type="button" className="button" onClick={() => onDelete(weight.slot)}>
                    Remove
                </button>
            ),
        },
    ];
    return weightColDefs;
};

type ItemOverrideTableEntry = AddonItemOverride & { orig?: AddonItemOverride };

const getItemOverrideColDefs = (
    onUpdate: (itemId: number, changes: Partial<Omit<AddonItemOverride, "itemId">>) => void,
    onDelete: (itemId: number) => void,
    categories: RollCatTableEntry[]
) => {
    const weightColDefs: ColumnDef<ItemOverrideTableEntry>[] = [
        { name: "Item", dataKey: "itemId", canSort: true, render: (item) => <ItemIconLink itemId={item.itemId} /> },
        {
            name: "Multiplier (%)",
            dataKey: "weightMult",
            canSort: true,
            defaultSort: "asc",
            render: (item) => {
                return (
                    <TableNumberSetting
                        value={item.weightMult}
                        min={0}
                        max={255}
                        changed={item.weightMult !== item.orig?.weightMult}
                        onChange={(weightMult) => onUpdate(item.weightMult, { weightMult })}
                    />
                );
            },
        },
        {
            name: "Disabled Categories",
            dataKey: "disabledCats",
            render: (item) => {
                const categoryNames = [
                    ...new Set([...categories.map((category) => category.name), ...[...item.disabledCats].sort()]),
                ];
                return (
                    <>
                        {!categoryNames.length ? <p>No roll categories configured.</p> : null}
                        <div className={styles.checkboxes}>
                            {categoryNames.map((name) => (
                                <label
                                    key={name}
                                    className={
                                        item.disabledCats.includes(name) !==
                                        (item.orig?.disabledCats.includes(name) ?? false)
                                            ? styles.changedCheckbox
                                            : ""
                                    }
                                >
                                    <input
                                        type="checkbox"
                                        checked={item.disabledCats.includes(name)}
                                        onChange={(event) =>
                                            onUpdate(item.itemId, {
                                                disabledCats: event.currentTarget.checked
                                                    ? [...item.disabledCats, name]
                                                    : item.disabledCats.filter((category) => category !== name),
                                            })
                                        }
                                    />
                                    {name}
                                </label>
                            ))}
                        </div>
                    </>
                );
            },
        },
        {
            name: "",
            dataKey: "itemId",
            render: (item) => (
                <button type="button" className="button" onClick={() => onDelete(item.itemId)}>
                    Remove
                </button>
            ),
        },
    ];
    return weightColDefs;
};

const AddonSettingsPage = (): JSX.Element => {
    const auth = useAuthContext();
    const loadctx = useLoadOverlayCtx();
    const toaster = useToaster();
    const loadingKey = useId();
    const canView = auth.hasPermission(AccPermissions.ADDON_SETTINGS_VIEW);
    const canEdit = canView && auth.hasPermission(AccPermissions.ADDON_SETTINGS_EDIT);
    const [loadedSettings, setLoadedSettings] = useState<AddonSettings>();
    const [currentSettings, setCurrentSettings] = useState<AddonSettings>();
    const [loadError, setLoadError] = useState("");
    const [saving, setSaving] = useState(false);
    const [newCategoryName, setNewCategoryName] = useState("");
    const [newSlot, setNewSlot] = useState("");
    const [newItemId, setNewItemId] = useState("");

    useEffect(() => {
        if (!canView) return;
        let active = true;
        setLoadError("");
        loadctx.setLoading(loadingKey, "Loading addon settings...");
        const load = async () => {
            if (!isItemDataLoaded()) {
                loadctx.setLoading("loadItemData", "Loading item data...");
                await loadItemData();
                loadctx.removeLoading("loadItemData");
            }

            try {
                const res = await apiGet<ApiAddonSettingRes>("/api/addonsettings");
                if (!active) return;
                if (res.error) throw new Error(res.error);
                setLoadedSettings(res.settings);
                setCurrentSettings(res.settings);
            } catch (error) {
                if (active) setLoadError(error instanceof Error ? error.message : "Could not load addon settings.");
            } finally {
                if (active) loadctx.removeLoading(loadingKey);
            }
        };
        load();
        return () => {
            active = false;
            loadctx.removeLoading(loadingKey);
        };
    }, [canView]);

    const updateSettings = (update: (settings: AddonSettings) => AddonSettings) => {
        if (!canEdit || saving) return;
        setCurrentSettings((settings) => (settings ? update(settings) : settings));
    };

    const hasChanges = loadedSettings && currentSettings ? addonSettingsHaveChanges(loadedSettings, currentSettings) : false;

    const onSubmit: FormEventHandler<HTMLFormElement> = async (event) => {
        event.preventDefault();
        if (!canEdit || saving || !hasChanges || !currentSettings) return;
        setSaving(true);
        loadctx.setLoading(`${loadingKey}-save`, "Updating addon settings...");
        try {
            const req: ApiSetAddonSettingReq = { settings: currentSettings };
            const res = await apiPost("/api/addonsettings", req);
            if (res.error) throw new Error(res.error);
            setLoadedSettings(currentSettings);
            toaster.addToast("Addon Settings Updated", "Your changes were saved.", "success");
        } catch (error) {
            toaster.addToast(
                "Addon Settings Update Failed",
                error instanceof Error ? error.message : "Could not save addon settings.",
                "error"
            );
        } finally {
            setSaving(false);
            loadctx.removeLoading(`${loadingKey}-save`);
        }
    };

    const addCategory = () => {
        const name = newCategoryName.trim();
        if (!currentSettings || !name) return;
        if (name.length > 20 || name.includes(",") || currentSettings.rollCats.some((category) => category.name === name)) {
            toaster.addToast("Invalid Category", "Use a unique name of at most 20 characters without commas.", "error");
            return;
        }
        const ordernum = Math.min(
            0xffffffff,
            Math.max(0, ...currentSettings.rollCats.map((category) => category.ordernum)) + 1
        );
        updateSettings((settings) => ({
            ...settings,
            rollCats: [
                ...settings.rollCats,
                {
                    name,
                    ordernum,
                    color: "ffffff",
                    costBaseFixed: 0,
                    costBasePercent: 0,
                    minPointsNeeded: 0,
                    isNeedRoll: false,
                    rollType: "roll",
                    noCompCostBaseFixed: 0,
                    noCompCostBasePercent: 0,
                },
            ],
        }));
        setNewCategoryName("");
    };

    const updateCategory = (name: string, changes?: Partial<Omit<AddonRollCategory, "name">>) =>
        updateSettings((settings) => ({
            ...settings,
            rollCats: settings.rollCats.map((category) => (category.name === name ? { ...category, ...changes } : category)),
        }));

    const deleteCategory = (name: string) => {
        updateSettings((settings) => {
            const newSettings: AddonSettings = { ...settings, rollCats: [...settings.rollCats] };
            const delPos = newSettings.rollCats.findIndex((v) => v.name === name);
            if (delPos !== -1) {
                newSettings.rollCats.splice(delPos, 1);
            }
            return newSettings;
        });
    };

    const addWeight = () => {
        const slot = Number(newSlot);
        if (!newSlot || !currentSettings || currentSettings.slotWeights.some((weight) => weight.slot === slot)) return;
        updateSettings((settings) => ({
            ...settings,
            slotWeights: [...settings.slotWeights, { slot, default: 100, classOverrides: [] }],
        }));
        setNewSlot("");
    };

    const updateWeight = (slot: number, changes: Partial<Omit<AddonCostWeight, "slot">>) =>
        updateSettings((settings) => ({
            ...settings,
            slotWeights: settings.slotWeights.map((weight) => (weight.slot === slot ? { ...weight, ...changes } : weight)),
        }));

    const deleteWeight = (slot: number) => {
        updateSettings((settings) => {
            const newSettings: AddonSettings = { ...settings, rollCats: [...settings.rollCats] };
            const delPos = newSettings.slotWeights.findIndex((v) => v.slot === slot);
            if (delPos !== -1) {
                newSettings.slotWeights.splice(delPos, 1);
            }
            return newSettings;
        });
    };

    const addItem = () => {
        const itemId = Number(newItemId);
        if (!Number.isInteger(itemId) || itemId <= 0 || itemId > 0xffffffff) {
            toaster.addToast("Invalid Item ID", "Enter a positive whole-number item ID up to 4294967295.", "error");
            return;
        }
        if (currentSettings?.itemOverrides.some((item) => item.itemId === itemId)) {
            toaster.addToast("Duplicate Item", "An override for this item already exists.", "error");
            return;
        }
        updateSettings((settings) => ({
            ...settings,
            itemOverrides: [...settings.itemOverrides, { itemId, weightMult: 100, disabledCats: [] }],
        }));
        setNewItemId("");
    };

    const updateItem = (itemId: number, changes: Partial<Omit<AddonItemOverride, "itemId">>) =>
        updateSettings((settings) => ({
            ...settings,
            itemOverrides: settings.itemOverrides.map((item) => (item.itemId === itemId ? { ...item, ...changes } : item)),
        }));

    const deleteItem = (itemId: number) => {
        updateSettings((settings) => {
            const newSettings: AddonSettings = { ...settings, rollCats: [...settings.rollCats] };
            const delPos = newSettings.itemOverrides.findIndex((v) => v.itemId === itemId);
            if (delPos !== -1) {
                newSettings.itemOverrides.splice(delPos, 1);
            }
            return newSettings;
        });
    };

    if (!canView) return <p role="alert">You do not have permission to view addon settings.</p>;

    if (!currentSettings || !loadedSettings) {
        return (
            <>
                <h1 className="pageHeading">Addon Settings</h1>
                {loadError ? (
                    <div>
                        <p role="alert">Could not load addon settings: {loadError}</p>
                    </div>
                ) : (
                    <p>Loading addon settings...</p>
                )}
            </>
        );
    }

    const rollCatCols = getRollCatColDefs(updateCategory, deleteCategory);
    const categories = currentSettings.rollCats.map((val) => {
        return { ...val, orig: loadedSettings.rollCats.find((v) => v.name === val.name) };
    });

    const weightCols = getSlotWeightColDefs(updateWeight, deleteWeight, canEdit);
    const weights = currentSettings.slotWeights.map((val) => {
        return {
            ...val,
            orig: loadedSettings.slotWeights.find((v) => v.slot === val.slot),
            name: inventoryTypeNames[val.slot as InventoryType] ?? `Slot ${val.slot}`,
        };
    });

    const itemCOls = getItemOverrideColDefs(updateItem, deleteItem, categories);
    const items = currentSettings.itemOverrides.map((val) => {
        return { ...val, orig: loadedSettings.itemOverrides.find((v) => v.itemId === val.itemId) };
    });

    return (
        <>
            <h1 className="pageHeading">Addon Settings</h1>
            {!canEdit && <p>You have view-only access to addon settings.</p>}
            <form onSubmit={onSubmit}>
                <fieldset className={styles.formFields} disabled={!canEdit || saving}>
                    <section>
                        <h2>Raid {strings.points}</h2>
                        <NumberSetting
                            label={"Start " + strings.points}
                            value={currentSettings.startPoints}
                            changed={currentSettings.startPoints !== loadedSettings.startPoints}
                            onChange={(startPoints) => updateSettings((settings) => ({ ...settings, startPoints }))}
                        />
                        <NumberSetting
                            label={"End " + strings.points}
                            value={currentSettings.endPoints}
                            changed={currentSettings.endPoints !== loadedSettings.endPoints}
                            onChange={(endPoints) => updateSettings((settings) => ({ ...settings, endPoints }))}
                        />
                    </section>
                    <section>
                        <h2>Roll Categories</h2>
                        <Tablel
                            columnDefs={rollCatCols}
                            data={categories}
                            sortCol="ordernum"
                            sortDir="asc"
                            className={styles.table}
                        />
                        {!categories.length && <p>No roll categories configured.</p>}
                        {canEdit && (
                            <div className={styles.addRow}>
                                <SettingInput
                                    label="New category name"
                                    value={newCategoryName}
                                    maxLength={20}
                                    onChange={setNewCategoryName}
                                />
                                <button
                                    type="button"
                                    className="button"
                                    disabled={!newCategoryName.trim()}
                                    onClick={addCategory}
                                >
                                    Add Category
                                </button>
                            </div>
                        )}
                    </section>
                    <section>
                        <h2>Slot Weights</h2>
                        <Tablel
                            columnDefs={weightCols}
                            data={weights}
                            sortCol="slot"
                            sortDir="asc"
                            className={styles.table}
                        />
                        {!currentSettings.slotWeights.length && <p>No slot weights configured.</p>}
                        {canEdit && (
                            <div className={styles.addRow}>
                                <label className={styles.field}>
                                    <span>New slot weight</span>
                                    <select
                                        className={formStyles.input}
                                        value={newSlot}
                                        onChange={(event) => setNewSlot(event.currentTarget.value)}
                                    >
                                        <option value="">Select a slot</option>
                                        {Object.entries(inventoryTypeNames)
                                            .filter(
                                                ([slot]) =>
                                                    !currentSettings.slotWeights.some(
                                                        (weight) => weight.slot === Number(slot)
                                                    )
                                            )
                                            .map(([slot, name]) => (
                                                <option key={slot} value={slot}>
                                                    {name}
                                                </option>
                                            ))}
                                    </select>
                                </label>
                                <button type="button" className="button" disabled={!newSlot} onClick={addWeight}>
                                    Add Slot Weight
                                </button>
                            </div>
                        )}
                    </section>
                    <section>
                        <h2>Item Overrides</h2>
                        <Tablel className={styles.table} columnDefs={itemCOls} data={items} sortCol="itemId" sortDir="asc" />
                        {!currentSettings.itemOverrides.length && <p>No item overrides configured.</p>}
                        {canEdit && (
                            <div className={styles.addRow}>
                                <SettingInput
                                    label="New item ID"
                                    type="number"
                                    min={1}
                                    max={0xffffffff}
                                    step={1}
                                    value={newItemId}
                                    onChange={setNewItemId}
                                />
                                <button type="button" className="button" disabled={!newItemId} onClick={addItem}>
                                    Add Item Override
                                </button>
                            </div>
                        )}
                    </section>
                </fieldset>
                {canEdit && (
                    <div className={styles.actions}>
                        <button className="button" type="submit" disabled={!hasChanges || saving}>
                            {saving ? "Saving..." : "Save"}
                        </button>
                        <button
                            type="button"
                            className="button"
                            disabled={!hasChanges || saving}
                            onClick={() => setCurrentSettings(loadedSettings)}
                        >
                            Reset Changes
                        </button>
                        <span role="status" className={hasChanges ? styles.haschanges : ""}>
                            {hasChanges ? "You have unsaved changes." : null}
                        </span>
                    </div>
                )}
            </form>
        </>
    );
};

export default AddonSettingsPage;
