import type { FormEventHandler, InputHTMLAttributes } from "react";
import { useEffect, useId, useState } from "react";
import { AccPermissions } from "@/shared/permissions";
import type {
    AddonCostWeight,
    AddonItemOverride,
    AddonRollCategory,
    AddonSettings,
    ApiAddonSettingRes,
} from "@/shared/types";
import type { ClassId, InventoryType } from "@/shared/wow";
import { classData, inventoryTypeNames } from "@/shared/wow";
import { useAuthContext } from "../AuthProvider";
import { useLoadOverlayCtx } from "../LoadOverlayProvider";
import { useToaster } from "../components/toaster/Toaster";
import { getAddonSettingsChanges } from "../data/addonSettings";
import { apiGet, apiPost } from "../serverApi";
import formStyles from "../components/form/form.module.css";
import settingsStyles from "../styles/pageSettings.module.css";
import styles from "../styles/pageAddonSettings.module.css";

type SettingInputProps = Omit<InputHTMLAttributes<HTMLInputElement>, "onChange" | "className"> & {
    label: string;
    changed?: boolean;
    onChange: (value: string) => void;
};

const SettingInput = ({ label, changed, onChange, ...props }: SettingInputProps): JSX.Element => {
    const id = useId();
    return (
        <div className={styles.field}>
            <label htmlFor={id}>{label}</label>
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
    const [loadAttempt, setLoadAttempt] = useState(0);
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
    }, [canView, loadAttempt]);

    const updateSettings = (update: (settings: AddonSettings) => AddonSettings) => {
        if (!canEdit || saving) return;
        setCurrentSettings((settings) => (settings ? update(settings) : settings));
    };

    const updateCategory = (name: string, changes: Partial<Omit<AddonRollCategory, "name">>) =>
        updateSettings((settings) => ({
            ...settings,
            rollCats: settings.rollCats.map((category) => (category.name === name ? { ...category, ...changes } : category)),
        }));

    const updateWeight = (slot: number, changes: Partial<Omit<AddonCostWeight, "slot">>) =>
        updateSettings((settings) => ({
            ...settings,
            slotWeights: settings.slotWeights.map((weight) => (weight.slot === slot ? { ...weight, ...changes } : weight)),
        }));

    const updateItem = (itemId: number, changes: Partial<Omit<AddonItemOverride, "itemId">>) =>
        updateSettings((settings) => ({
            ...settings,
            itemOverrides: settings.itemOverrides.map((item) => (item.itemId === itemId ? { ...item, ...changes } : item)),
        }));

    const changes = loadedSettings && currentSettings ? getAddonSettingsChanges(loadedSettings, currentSettings) : {};
    const hasChanges = Object.keys(changes).length > 0;

    const onSubmit: FormEventHandler<HTMLFormElement> = async (event) => {
        event.preventDefault();
        if (!canEdit || saving || !hasChanges || !currentSettings) return;
        setSaving(true);
        loadctx.setLoading(`${loadingKey}-save`, "Updating addon settings...");
        try {
            const res = await apiPost("/api/addonsettings", changes);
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
            rollCats: [...settings.rollCats, { name, ordernum, color: "ffffff", costBaseFixed: 0, costBasePercent: 0 }],
        }));
        setNewCategoryName("");
    };

    const addWeight = () => {
        const slot = Number(newSlot);
        if (!newSlot || !currentSettings || currentSettings.slotWeights.some((weight) => weight.slot === slot)) return;
        updateSettings((settings) => ({
            ...settings,
            slotWeights: [...settings.slotWeights, { slot, default: 1, classOverrides: [] }],
        }));
        setNewSlot("");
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
            itemOverrides: [...settings.itemOverrides, { itemId, weightMult: 1, disabledCats: [] }],
        }));
        setNewItemId("");
    };

    if (!canView) return <p role="alert">You do not have permission to view addon settings.</p>;

    if (!currentSettings || !loadedSettings) {
        return (
            <>
                <h1 className="pageHeading">Addon Settings</h1>
                {loadError ? (
                    <div>
                        <p role="alert">Could not load addon settings: {loadError}</p>
                        <button className="button" onClick={() => setLoadAttempt((attempt) => attempt + 1)}>
                            Retry
                        </button>
                    </div>
                ) : (
                    <p>Loading addon settings...</p>
                )}
            </>
        );
    }

    const categories = [...currentSettings.rollCats].sort((a, b) => a.ordernum - b.ordernum || a.name.localeCompare(b.name));

    return (
        <>
            <h1 className="pageHeading">Addon Settings</h1>
            {!canEdit && <p>You have view-only access to addon settings.</p>}
            <form onSubmit={onSubmit}>
                <fieldset className={styles.formFields} disabled={!canEdit || saving}>
                    <section>
                        <h2>Raid Points</h2>
                        <NumberSetting
                            label="Start points"
                            value={currentSettings.startPoints}
                            changed={changes.startPoints !== undefined}
                            onChange={(startPoints) => updateSettings((settings) => ({ ...settings, startPoints }))}
                        />
                        <NumberSetting
                            label="End points"
                            value={currentSettings.endPoints}
                            changed={changes.endPoints !== undefined}
                            onChange={(endPoints) => updateSettings((settings) => ({ ...settings, endPoints }))}
                        />
                    </section>
                    <section>
                        <h2>Roll Categories</h2>
                        {!categories.length && <p>No roll categories configured.</p>}
                        {categories.map((category) => {
                            const previous = loadedSettings.rollCats.find((entry) => entry.name === category.name);
                            return (
                                <fieldset key={category.name} className={styles.record}>
                                    <legend>{category.name}</legend>
                                    <NumberSetting
                                        label="Display order"
                                        value={category.ordernum}
                                        min={0}
                                        max={0xffffffff}
                                        changed={category.ordernum !== previous?.ordernum}
                                        onChange={(ordernum) => updateCategory(category.name, { ordernum })}
                                    />
                                    <SettingInput
                                        label="Color"
                                        type="color"
                                        value={`#${category.color}`}
                                        changed={category.color !== previous?.color}
                                        onChange={(color) => updateCategory(category.name, { color: color.slice(1) })}
                                    />
                                    <NumberSetting
                                        label="Fixed base cost"
                                        value={category.costBaseFixed}
                                        min={0}
                                        max={65535}
                                        changed={category.costBaseFixed !== previous?.costBaseFixed}
                                        onChange={(costBaseFixed) => updateCategory(category.name, { costBaseFixed })}
                                    />
                                    <NumberSetting
                                        label="Percent base cost"
                                        value={category.costBasePercent}
                                        min={0}
                                        max={255}
                                        changed={category.costBasePercent !== previous?.costBasePercent}
                                        onChange={(costBasePercent) => updateCategory(category.name, { costBasePercent })}
                                    />
                                </fieldset>
                            );
                        })}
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
                        {!currentSettings.slotWeights.length && <p>No slot weights configured.</p>}
                        {[...currentSettings.slotWeights]
                            .sort((a, b) => a.slot - b.slot)
                            .map((weight) => {
                                const previous = loadedSettings.slotWeights.find((entry) => entry.slot === weight.slot);
                                const availableClasses = Object.entries(classData).filter(
                                    ([classId]) =>
                                        !weight.classOverrides.some((override) => override.classId === Number(classId))
                                );
                                return (
                                    <fieldset key={weight.slot} className={styles.record}>
                                        <legend>
                                            {inventoryTypeNames[weight.slot as InventoryType] ?? `Slot ${weight.slot}`}
                                        </legend>
                                        <NumberSetting
                                            label="Default multiplier"
                                            value={weight.default}
                                            min={0}
                                            max={255}
                                            changed={weight.default !== previous?.default}
                                            onChange={(value) => updateWeight(weight.slot, { default: value })}
                                        />
                                        <h3>Class Overrides</h3>
                                        {!weight.classOverrides.length && <p>All classes use the default multiplier.</p>}
                                        {[...weight.classOverrides]
                                            .sort((a, b) => a.classId - b.classId)
                                            .map((override) => (
                                                <div key={override.classId} className={styles.overrideRow}>
                                                    <NumberSetting
                                                        label={
                                                            classData[override.classId as ClassId]?.name ??
                                                            `Class ${override.classId}`
                                                        }
                                                        value={override.mult}
                                                        min={0}
                                                        max={255}
                                                        changed={
                                                            override.mult !==
                                                            previous?.classOverrides.find(
                                                                (entry) => entry.classId === override.classId
                                                            )?.mult
                                                        }
                                                        onChange={(mult) =>
                                                            updateWeight(weight.slot, {
                                                                classOverrides: weight.classOverrides.map((entry) =>
                                                                    entry.classId === override.classId
                                                                        ? { ...entry, mult }
                                                                        : entry
                                                                ),
                                                            })
                                                        }
                                                    />
                                                    {canEdit && (
                                                        <button
                                                            type="button"
                                                            className="button"
                                                            aria-label={`Remove ${classData[override.classId as ClassId]?.name ?? override.classId} override for ${inventoryTypeNames[weight.slot as InventoryType] ?? weight.slot}`}
                                                            onClick={() =>
                                                                updateWeight(weight.slot, {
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
                                            <label className={styles.field}>
                                                <span>Add class override</span>
                                                <select
                                                    className={formStyles.input}
                                                    value=""
                                                    onChange={(event) =>
                                                        updateWeight(weight.slot, {
                                                            classOverrides: [
                                                                ...weight.classOverrides,
                                                                {
                                                                    classId: Number(event.currentTarget.value),
                                                                    mult: weight.default,
                                                                },
                                                            ],
                                                        })
                                                    }
                                                >
                                                    <option value="" disabled>
                                                        Select a class
                                                    </option>
                                                    {availableClasses.map(([classId, data]) => (
                                                        <option key={classId} value={classId}>
                                                            {data.name}
                                                        </option>
                                                    ))}
                                                </select>
                                            </label>
                                        )}
                                    </fieldset>
                                );
                            })}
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
                        {!currentSettings.itemOverrides.length && <p>No item overrides configured.</p>}
                        {[...currentSettings.itemOverrides]
                            .sort((a, b) => a.itemId - b.itemId)
                            .map((item) => {
                                const previous = loadedSettings.itemOverrides.find((entry) => entry.itemId === item.itemId);
                                const categoryNames = [
                                    ...new Set([
                                        ...categories.map((category) => category.name),
                                        ...[...item.disabledCats].sort(),
                                    ]),
                                ];
                                return (
                                    <fieldset key={item.itemId} className={styles.record}>
                                        <legend>Item {item.itemId}</legend>
                                        <NumberSetting
                                            label="Weight multiplier"
                                            value={item.weightMult}
                                            min={0}
                                            max={255}
                                            changed={item.weightMult !== previous?.weightMult}
                                            onChange={(weightMult) => updateItem(item.itemId, { weightMult })}
                                        />
                                        <h3>Disabled Categories</h3>
                                        {!categoryNames.length && <p>No roll categories configured.</p>}
                                        <div className={styles.checkboxes}>
                                            {categoryNames.map((name) => (
                                                <label
                                                    key={name}
                                                    className={
                                                        item.disabledCats.includes(name) !==
                                                        (previous?.disabledCats.includes(name) ?? false)
                                                            ? styles.changedCheckbox
                                                            : ""
                                                    }
                                                >
                                                    <input
                                                        type="checkbox"
                                                        checked={item.disabledCats.includes(name)}
                                                        onChange={(event) =>
                                                            updateItem(item.itemId, {
                                                                disabledCats: event.currentTarget.checked
                                                                    ? [...item.disabledCats, name]
                                                                    : item.disabledCats.filter(
                                                                          (category) => category !== name
                                                                      ),
                                                            })
                                                        }
                                                    />
                                                    {name}
                                                </label>
                                            ))}
                                        </div>
                                    </fieldset>
                                );
                            })}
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
                        <span role="status">{hasChanges ? "You have unsaved changes." : "No unsaved changes."}</span>
                    </div>
                )}
            </form>
        </>
    );
};

export default AddonSettingsPage;
