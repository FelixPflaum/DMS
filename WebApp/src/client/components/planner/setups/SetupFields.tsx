import { MAX_GROUPS } from "@/shared/planner";

export const groupOptions = Array.from({ length: MAX_GROUPS }, (_, index) => (
    <option key={index} value={index + 1}>
        {index + 1}
    </option>
));

export const noChannel = "<No discord channel>";

export function ChannelSelect({
    channels,
    value,
    change,
    disabled,
}: {
    channels: Map<string, string>;
    value: string | null;
    change: (value: string | null) => void;
    disabled: boolean;
}): JSX.Element {
    return (
        <select
            aria-label="Discord channel"
            value={value ?? ""}
            onChange={(event) => change(event.target.value || null)}
            disabled={disabled}
        >
            <option value="">{noChannel}</option>
            {value && !channels.has(value) && (
                <option value={value} disabled>
                    {value} (unavailable)
                </option>
            )}
            {[...channels].map(([key, label]) => (
                <option key={key} value={key}>
                    {label}
                </option>
            ))}
        </select>
    );
}
