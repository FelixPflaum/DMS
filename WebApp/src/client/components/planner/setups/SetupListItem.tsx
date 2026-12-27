import { BENCH_START, GROUP_SIZE, type RaidSetup } from "@/shared/planner";
import { formatDayHeader } from "../formatting";

type Props = {
    setup: RaidSetup;
    busy: boolean;
    select: () => void;
    children?: React.ReactNode;
};

export default function SetupListItem({ setup, busy, select, children }: Props): JSX.Element {
    const filled = setup.slots.filter((slot) => slot.position < BENCH_START).length;
    return (
        <li>
            <button type="button" disabled={busy} onClick={select}>
                <time dateTime={`${setup.day}T${setup.time}`}>
                    {formatDayHeader(setup.day)} {setup.time}
                </time>
                <strong>
                    {setup.title}
                    {children}
                </strong>
                <span>
                    {filled}/{setup.groupCount * GROUP_SIZE} players
                </span>
                {setup.locked && <span>Locked</span>}
            </button>
        </li>
    );
}
