import type { SetupDetails } from "./types";
import common from "@/client/styles/planner/planner.module.css";
import { MAX_GROUPS, MAX_SETUP_TITLE_LENGTH } from "@/shared/planner";

export const groupOptions = Array.from({ length: MAX_GROUPS }, (_, index) => (
    <option key={index} value={index + 1}>
        {index + 1}
    </option>
));

export const noChannel = "<No discord channel>";

type Props = {
    values: SetupDetails;
    change: (values: SetupDetails) => void;
    channels: Map<string, string>;
    disabled: boolean;
    inline?: boolean;
    children?: React.ReactNode;
};

export function SetupFields({ values, change, channels, disabled, inline, children }: Props): JSX.Element {
    const { title, day, time, discordChannel } = values;
    const labelClass = inline ? common.srOnly : undefined;
    return (
        <>
            <label>
                <span className={labelClass}>Title</span>
                <input
                    required
                    name="title"
                    maxLength={MAX_SETUP_TITLE_LENGTH}
                    disabled={disabled}
                    value={title}
                    onChange={(event) => change({ ...values, title: event.target.value })}
                />
            </label>
            <label>
                <span className={labelClass}>Date</span>
                <input
                    required
                    name="day"
                    type="date"
                    disabled={disabled}
                    value={day}
                    onChange={(event) => change({ ...values, day: event.target.value })}
                />
            </label>
            <label>
                <span className={labelClass}>Time</span>
                <input
                    required
                    name="time"
                    type="time"
                    disabled={disabled}
                    value={time}
                    onChange={(event) => change({ ...values, time: event.target.value })}
                />
            </label>
            {children}
            <label>
                <span className={labelClass}>Discord channel</span>
                <select
                    value={discordChannel ?? ""}
                    onChange={(event) => change({ ...values, discordChannel: event.target.value || null })}
                    disabled={disabled}
                >
                    <option value="">{noChannel}</option>
                    {discordChannel && !channels.has(discordChannel) && (
                        <option value={discordChannel} disabled>
                            {discordChannel} (unavailable)
                        </option>
                    )}
                    {[...channels].map(([key, label]) => (
                        <option key={key} value={key}>
                            {label}
                        </option>
                    ))}
                </select>
            </label>
        </>
    );
}
