import { useState } from "react";
import { channelKey, roleKey } from "@/shared/planner";
import { usePlannerChannels, usePlannerRoles } from "./usePlannerDiscord";
import type { PlannerActions } from "./usePlannerMutations";
import common from "@/client/styles/planner/planner.module.css";
import styles from "@/client/styles/planner/plannerSettings.module.css";

type Props = Pick<PlannerActions, "busy" | "mutate"> & { revision: number; rolesRevision: number; defaultSetupTime: string };

export default function PlannerSettings({ busy, mutate, revision, rolesRevision, defaultSetupTime }: Props): JSX.Element {
    const channels = usePlannerChannels(revision);
    const roles = usePlannerRoles(rolesRevision);
    return (
        <>
            <section>
                <h2>Raid setups</h2>
                <form
                    key={defaultSetupTime}
                    className={common.toolbar}
                    onSubmit={(event) => {
                        event.preventDefault();
                        const time = new FormData(event.currentTarget).get("time");
                        if (typeof time === "string" && time !== defaultSetupTime)
                            mutate("/default-time", { time, previous: defaultSetupTime });
                    }}
                >
                    <label>
                        Default time{" "}
                        <input type="time" name="time" required defaultValue={defaultSetupTime} disabled={busy} />
                    </label>
                    <button className="button" type="submit" disabled={busy}>
                        Save
                    </button>
                </form>
                <p>Applies to new setups only. Times use the server’s local time zone.</p>
            </section>
            <DiscordSettings busy={busy} mutate={mutate} kind="channels" {...channels} />
            <DiscordSettings busy={busy} mutate={mutate} kind="roles" {...roles} />
        </>
    );
}

type SettingsProps = Pick<Props, "busy" | "mutate"> &
    (ReturnType<typeof usePlannerChannels> | ReturnType<typeof usePlannerRoles>) & { kind: "channels" | "roles" };

function DiscordSettings({ busy, mutate, kind, data, loading, error, reload }: SettingsProps): JSX.Element {
    const [search, setSearch] = useState("");
    const singular = kind === "channels" ? "channel" : "role";
    const items = !data
        ? []
        : "channels" in data
          ? data.channels.map((item) => ({ ...item, key: channelKey(item), label: "#" + item.channelName }))
          : data.roles.map((item) => ({ ...item, key: roleKey(item), label: item.roleName }));
    const byKey = new Map(items.map((item) => [item.key, item]));
    const allowed = new Set(data?.allowed);
    const query = search.trim().toLowerCase();
    const available = items.filter(
        (item) => !allowed.has(item.key) && `${item.serverName} ${item.label}`.toLowerCase().includes(query)
    );

    function renderItem(key: string): JSX.Element {
        const item = byKey.get(key);
        const remove = allowed.has(key);
        return (
            <li key={key}>
                {item?.serverIcon ? (
                    <img src={item.serverIcon} alt="" width={32} height={32} />
                ) : (
                    <span className={styles.serverInitial}>{item?.serverName.slice(0, 1) ?? "?"}</span>
                )}
                <span title={key}>
                    {item ? (
                        <>
                            {item.serverName} <strong>{item.label}</strong>
                        </>
                    ) : (
                        `Unavailable ${singular} (${key})`
                    )}
                </span>
                <button
                    type="button"
                    className="button"
                    disabled={busy || loading || !!error}
                    onClick={() => {
                        const next = new Set(allowed);
                        if (remove) next.delete(key);
                        else next.add(key);
                        mutate(`/${kind}`, { allowed: [...next], previous: [...allowed].join(",") });
                    }}
                >
                    {remove ? "Remove" : "Add"}
                </button>
            </li>
        );
    }

    return (
        <section>
            <div className={common.toolbar}>
                <h2>Discord {kind}</h2>
                <button className="button" type="button" disabled={busy || loading} onClick={reload}>
                    Refresh
                </button>
            </div>
            <p>
                {kind === "channels"
                    ? "Choose where the raid planner may post setups."
                    : "Members with any allowed role can be linked to roster players. Reload the planner to refresh members."}{" "}
                Changes save immediately.
            </p>
            {loading && <p role="status">Loading {kind}…</p>}
            {error && (
                <p role="alert" className={common.warning}>
                    {error}
                </p>
            )}
            {data && (
                <>
                    {!data.botReady && (
                        <p className={common.warning}>The Discord bot is offline. Refresh when it reconnects.</p>
                    )}
                    <h3>Allowed {kind}</h3>
                    {allowed.size ? (
                        <ul className={styles.channelList}>{data.allowed.map(renderItem)}</ul>
                    ) : (
                        <p>No {kind} allowed.</p>
                    )}
                    {data.botReady && (
                        <>
                            <div className={common.toolbar}>
                                <h3>Available {kind}</h3>
                                <input
                                    type="search"
                                    aria-label={`Filter by server or ${singular}`}
                                    placeholder={`Server or ${singular}`}
                                    value={search}
                                    onChange={(event) => setSearch(event.target.value)}
                                />
                            </div>
                            {available.length ? (
                                <ul className={styles.channelList}>{available.map((item) => renderItem(item.key))}</ul>
                            ) : (
                                <p>{query ? `No matching ${kind}.` : `No additional ${kind} available.`}</p>
                            )}
                        </>
                    )}
                </>
            )}
        </section>
    );
}
