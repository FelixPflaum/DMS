import type { FormEventHandler } from "react";
import { useEffect, useRef, useState } from "react";
import TextInput from "../components/form/TextInput";
import NumberInput from "../components/form/NumberInput";
import { useLoadOverlayCtx } from "../LoadOverlayProvider";
import { apiGet, apiPost } from "../serverApi";
import type {
    ApiBackupListRes,
    ApiDynSettings,
    ApiItemDbStatusRes,
    ApiItemDbUpdateRes,
    ApiMakeBackupRes,
    ApiSetSettingReq,
    ApiSettingRes,
} from "@/shared/types";
import StaticFormRow from "../components/form/StaticFormRow";
import styles from "../styles/pageSettings.module.css";
import DateTimeInput from "../components/form/DateTimeInput";
import FileList from "../components/fileList/FileList";
import StringArrayInput from "../components/form/StringArrayInput";
import PermissionInput from "../components/form/PermissionInput";
import { useToaster } from "../components/toaster/Toaster";
import { useAuthContext } from "../AuthProvider";
import { AccPermissions } from "@/shared/permissions";

const ItemDatabase = (): JSX.Element => {
    const auth = useAuthContext();
    const toaster = useToaster();
    const [status, setStatus] = useState<ApiItemDbStatusRes>();
    const [starting, setStarting] = useState(false);

    useEffect(() => {
        let cancelled = false;
        let timer: number;
        const refresh = async () => {
            try {
                const data = await apiGet<ApiItemDbStatusRes>("/api/items/status");
                if (cancelled) return;
                if (data.error) throw new Error(data.error);
                setStatus(data);
                if (data.state === "running") timer = window.setTimeout(refresh, 3000);
            } catch (error) {
                if (cancelled) return;
                setStatus(undefined);
                toaster.addToast("Could not load item database status", String(error), "error");
            }
        };
        if (!starting) refresh();
        return () => {
            cancelled = true;
            window.clearTimeout(timer);
        };
    }, [starting]);

    const update = async () => {
        setStarting(true);
        try {
            const res = await apiPost<ApiItemDbUpdateRes>("/api/items/update", {});
            if (res.error) throw new Error(res.error);
            if (res.alreadyRunning) toaster.addToast("Item Database", "An update is already running.", "info");
        } catch (error) {
            toaster.addToast("Could not start item database update", String(error), "error");
        } finally {
            setStarting(false);
        }
    };

    const running = starting || status?.state === "running";
    return (
        <div>
            <h2 className="pageheading2">Item Database</h2>
            {status && (
                <>
                    <StaticFormRow label="Version" value={status.version ?? "Not installed"} />
                    <StaticFormRow
                        label="Last updated"
                        value={status.updated ? new Date(status.updated).toLocaleString() : "Never"}
                    />
                </>
            )}
            {running ? <p>Update in progress...</p> : status?.state === "failed" && <p>Last update failed.</p>}
            {auth.hasPermission(AccPermissions.ADMIN) && (
                <button className="button" disabled={running} onClick={update}>
                    Update Item Database
                </button>
            )}
        </div>
    );
};

const SettingsPage = (): JSX.Element => {
    const loadctx = useLoadOverlayCtx();
    const toaster = useToaster();
    const [loadedSettings, setLoadedSettings] = useState<ApiDynSettings | undefined>();
    const [currentSettings, setCurrentSettings] = useState<ApiDynSettings | undefined>();
    const submitBtnRef = useRef<HTMLButtonElement>(null);
    const rows: JSX.Element[] = [];

    useEffect(() => {
        loadctx.setLoading("fetchsettings", "Loading settings...");
        apiGet<ApiSettingRes>("/api/settings/get").then((res) => {
            loadctx.removeLoading("fetchsettings");
            if (res.error) return alert("Could not load settings data: " + res.error);
            setLoadedSettings(res.settings);
            setCurrentSettings(res.settings);
        });
    }, []);

    const onInputChange = (key: string, val: string | number | string[]) => {
        if (!currentSettings) return;
        if (!(key in currentSettings)) return;
        const newSettings = { ...currentSettings };
        // @ts-ignore
        newSettings[key as keyof ApiDynSettings] = val;
        setCurrentSettings(newSettings);
    };

    if (currentSettings && loadedSettings) {
        let key: keyof ApiDynSettings;
        for (key in currentSettings) {
            const val = currentSettings[key];
            const isChanged = val != loadedSettings[key];
            const addedClass = isChanged ? styles.changedInput : "";
            if (Array.isArray(val)) {
                rows.push(
                    <StringArrayInput
                        customInputClass={addedClass}
                        key={key}
                        label={key}
                        onChangeKey={key}
                        value={val}
                        onChange={onInputChange}
                    ></StringArrayInput>
                );
            } else if (key == "nextAutoDecay") {
                rows.push(
                    <DateTimeInput
                        customInputClass={addedClass}
                        key={key}
                        label={key}
                        timestamp={val}
                        onChangeKey={key}
                        onChange={onInputChange}
                    ></DateTimeInput>
                );
            } else if (key == "defaultPerms") {
                rows.push(
                    <PermissionInput
                        customInputClass={addedClass}
                        key={key}
                        label={key}
                        perms={val}
                        onChangeKey={key}
                        onChange={onInputChange}
                    ></PermissionInput>
                );
            } else if (typeof val === "string") {
                rows.push(
                    <TextInput
                        customInputClass={addedClass}
                        key={key}
                        label={key}
                        value={val}
                        onChangeKey={key}
                        onChange={onInputChange}
                    ></TextInput>
                );
            } else if (typeof val === "number") {
                rows.push(
                    <NumberInput
                        customInputClass={addedClass}
                        key={key}
                        label={key}
                        value={val}
                        onChangeKey={key}
                        onChange={onInputChange}
                    ></NumberInput>
                );
            } else {
                rows.push(<StaticFormRow key={key} label={key} value={val}></StaticFormRow>);
            }
        }
    }

    const onSubmit: FormEventHandler<HTMLFormElement> = (event) => {
        event.preventDefault();
        if (!loadedSettings || !currentSettings) return;

        const setReq: ApiSetSettingReq = { changes: [] };

        let settingKey: keyof ApiDynSettings;
        for (settingKey in currentSettings) {
            const valCurrent = currentSettings[settingKey];
            if (valCurrent != loadedSettings[settingKey]) {
                setReq.changes.push({
                    key: settingKey,
                    value: valCurrent,
                });
            }
        }

        if (setReq.changes.length == 0) return;

        loadctx.setLoading("setsettings", "Updating settings...");
        apiPost("/api/settings/set", setReq).then((res) => {
            loadctx.removeLoading("setsettings");
            if (res.error) {
                toaster.addToast("Settings Update Failed", res.error, "error");
            } else {
                toaster.addToast(
                    "Settings Updated",
                    `Updated settngs: ${setReq.changes.map((v) => v.key).join(", ")}`,
                    "success"
                );
                setLoadedSettings({ ...currentSettings });
            }
        });
    };

    const [backList, setBackupList] = useState<string[]>([]);
    const [backupPath, setBackupPath] = useState<string[]>([]);
    const [selectedBackup, setSelectedBackup] = useState<string[] | undefined>();

    const onFileSelect = (file: string) => {
        if (backupPath.length < 2) {
            setBackupPath([...backupPath, file]);
        } else {
            console.log(file);
            setSelectedBackup([...backupPath, file]);
        }
    };

    const onBack = () => {
        if (backupPath.length > 0) {
            setBackupPath(backupPath.slice(0, -1));
            setSelectedBackup(undefined);
        }
    };

    const makeBackup = () => {
        loadctx.setLoading("makemackup", "Creating backup...");
        apiPost<ApiMakeBackupRes>("/api/backup/make", {}).then((res) => {
            loadctx.removeLoading("makemackup");
            if (res.error) {
                toaster.addToast("Creating Backup Failed", res.error, "error");
                return;
            }
            toaster.addToast("Backup Created", res.file, "success");
        });
    };

    const applyBackup = () => {
        if (!selectedBackup) return;
        const confirmWord = "YES";
        const promptRes = prompt(
            `Really apply backup?\nBackup file: ${selectedBackup[selectedBackup.length - 1]}\n\nThis will remove any changes made since that backup!\n\nEnter ${confirmWord} to confirm.`
        );
        if (promptRes && promptRes == confirmWord) {
            loadctx.setLoading("applybackup", "Applying backup...");
            apiPost("/api/backup/apply", { path: selectedBackup }).then((res) => {
                loadctx.removeLoading("applybackup");
                if (res.error) {
                    toaster.addToast("Backup Import Failed", res.error, "error");
                    return;
                }
                toaster.addToast(
                    "Backup Applied",
                    `Data from backup ${selectedBackup[selectedBackup.length - 1]} was loaded.`,
                    "success"
                );
                setSelectedBackup(undefined);
            });
        }
    };

    useEffect(() => {
        loadctx.setLoading("fetchbackuplist", "Loading backup list...");
        apiGet<ApiBackupListRes>("/api/backup/list/" + backupPath.join("/")).then((res) => {
            loadctx.removeLoading("fetchbackuplist");
            if (res.error) return toaster.addToast("Loading Backup List Failed", res.error, "error");
            setBackupList(res.list);
        });
    }, [backupPath]);

    const backupSelection = selectedBackup ? (
        <div className={styles.selectedBackupWrap}>
            <span className={styles.selectedBackupLabel}>Selected Backup</span>
            <span className={styles.selectedBackupName}>{selectedBackup.join("/")}</span>
            <button className="button" onClick={applyBackup}>
                Apply Backup
            </button>
        </div>
    ) : (
        <></>
    );

    return (
        <>
            <h1 className="pageHeading">Settings</h1>
            <form onSubmit={onSubmit}>
                {rows}
                <div>
                    <button className="button" ref={submitBtnRef}>
                        Save
                    </button>
                </div>
            </form>
            <ItemDatabase />
            <div>
                <h2 className="pageheading2">Backups</h2>
                <button className="button" onClick={makeBackup}>
                    Create New Backup
                </button>
                <h3 className="pageheading3">Backup List</h3>
                <div className={styles.fileListWrap}>
                    <FileList path={backupPath} files={backList} onBack={onBack} onSelect={onFileSelect}></FileList>
                </div>
                {backupSelection}
            </div>
        </>
    );
};

export default SettingsPage;
