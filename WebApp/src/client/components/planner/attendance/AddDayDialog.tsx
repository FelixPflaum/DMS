import { useEffect, useMemo, useState } from "react";
import type { PlannerActions } from "../usePlannerMutations";
import { PlannerDialog } from "../PlannerControls";
import { localDay } from "../formatting";
import common from "@/client/styles/planner/planner.module.css";
import styles from "@/client/styles/planner/calendar.module.css";

type Props = Pick<PlannerActions, "busy" | "mutate"> & { days: string[]; close: () => void };
const weekdays = ["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"];
const monthFormat = new Intl.DateTimeFormat("en", { month: "long", year: "numeric", timeZone: "UTC" });
const dayFormat = new Intl.DateTimeFormat("en", { dateStyle: "full", timeZone: "UTC" });

export default function AddDayDialog({ days, busy, mutate, close }: Props): JSX.Element {
    const today = localDay();
    const [month, setMonth] = useState(() => new Date(today.slice(0, 7) + "-01T00:00:00Z"));
    const [selected, setSelected] = useState<string[]>([]);
    const [focused, setFocused] = useState(today);
    const [error, setError] = useState("");
    const existing = useMemo(() => new Set(days), [days]);
    const year = month.getUTCFullYear();
    const monthIndex = month.getUTCMonth();
    const offset = (month.getUTCDay() + 6) % 7;
    const length = new Date(Date.UTC(year, monthIndex + 1, 0)).getUTCDate();
    const dates = Array.from({ length }, (_, index) =>
        new Date(Date.UTC(year, monthIndex, index + 1)).toISOString().slice(0, 10)
    );
    const tabStop = dates.includes(focused) && !existing.has(focused) ? focused : dates.find((date) => !existing.has(date));

    // Another manager can add a selected day while this dialog is open.
    useEffect(() => {
        setSelected((dates) => dates.filter((date) => !existing.has(date)));
    }, [existing]);

    function toggle(date: string): void {
        setError("");
        setSelected((dates) => (dates.includes(date) ? dates.filter((item) => item !== date) : [...dates, date]));
    }

    return (
        <PlannerDialog title="Add attendance days" close={() => !busy && close()}>
            <form
                onSubmit={async (event) => {
                    event.preventDefault();
                    const dates = selected.filter((date) => !existing.has(date));
                    if (!dates.length || busy) return;
                    setError("");
                    if (await mutate("/day/add", { days: dates }, setError)) close();
                }}
            >
                <fieldset className={styles.calendar} disabled={busy}>
                    <legend className={common.srOnly}>Select attendance days</legend>
                    <div className={styles.monthNav}>
                        <button
                            type="button"
                            aria-label="Previous month"
                            disabled={year === 1000 && monthIndex === 0}
                            onClick={() => setMonth(new Date(Date.UTC(year, monthIndex - 1, 1)))}
                        >
                            ‹
                        </button>
                        <strong aria-live="polite">{monthFormat.format(month)}</strong>
                        <button
                            type="button"
                            aria-label="Next month"
                            disabled={year === 9999 && monthIndex === 11}
                            onClick={() => setMonth(new Date(Date.UTC(year, monthIndex + 1, 1)))}
                        >
                            ›
                        </button>
                    </div>
                    <div className={styles.monthGrid}>
                        {weekdays.map((day) => (
                            <span key={day} aria-hidden="true">
                                {day}
                            </span>
                        ))}
                        {dates.map((date, index) => {
                            const added = existing.has(date);
                            const label = dayFormat.format(new Date(date)) + (added ? " (already added)" : "");
                            return (
                                <button
                                    key={date}
                                    type="button"
                                    style={index === 0 ? { gridColumnStart: offset + 1 } : undefined}
                                    aria-label={label}
                                    title={label}
                                    disabled={added}
                                    tabIndex={date === tabStop ? 0 : -1}
                                    onFocus={() => setFocused(date)}
                                    onKeyDown={(event) => {
                                        const steps: Record<string, number> = {
                                            ArrowLeft: -1,
                                            ArrowRight: 1,
                                            ArrowUp: -7,
                                            ArrowDown: 7,
                                        };
                                        const step = steps[event.key];
                                        if (!step) return;
                                        event.preventDefault();
                                        let target = index + step;
                                        while (dates[target] && existing.has(dates[target])) target += step;
                                        event.currentTarget.parentElement?.querySelectorAll("button")[target]?.focus();
                                    }}
                                    aria-current={date === today ? "date" : undefined}
                                    aria-pressed={selected.includes(date)}
                                    onClick={() => toggle(date)}
                                >
                                    {index + 1}
                                </button>
                            );
                        })}
                    </div>
                    <div className={styles.calendarSummary}>
                        <span role="status">
                            {selected.length} {selected.length === 1 ? "day" : "days"} selected
                        </span>
                        <button
                            type="button"
                            disabled={!selected.length}
                            onClick={() => {
                                setSelected([]);
                                setError("");
                            }}
                        >
                            Clear
                        </button>
                    </div>
                    {error && (
                        <p className={common.error} role="alert">
                            {error}
                        </p>
                    )}
                    <div className={common.actions}>
                        <button className="button" type="submit" disabled={!selected.length}>
                            Add
                        </button>
                        <button className="button" type="button" onClick={close}>
                            Cancel
                        </button>
                    </div>
                </fieldset>
            </form>
        </PlannerDialog>
    );
}
