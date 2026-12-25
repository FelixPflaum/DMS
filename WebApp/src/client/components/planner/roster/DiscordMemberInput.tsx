import { memberLabel } from "../../../data/planner";
import type { RosterProps } from "./types";

type Props = Pick<RosterProps, "directory"> & { value: string; onChange: (value: string) => void };

export default function DiscordMemberInput({ directory, value, onChange }: Props): JSX.Element {
    return (
        <>
            <label>
                Discord member{" "}
                <input
                    type="text"
                    list="planner-discord-members"
                    autoComplete="off"
                    disabled={directory.loading || !!directory.error}
                    placeholder={directory.loading ? "Loading members…" : "Optional"}
                    value={value}
                    onChange={(event) => onChange(event.target.value)}
                />
            </label>
            <datalist id="planner-discord-members">
                {directory.data?.members.map((member) => <option key={member.id} value={memberLabel(member)} />)}
            </datalist>
        </>
    );
}
