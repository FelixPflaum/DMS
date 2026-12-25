import { useMemo, useState } from "react";
import { memberLabel } from "../../../data/planner";
import type { RaidPlayer } from "@/shared/planner";
import { CharacterLabel, mainName, RoleIcons, shortenName } from "../PlannerControls";
import common from "@/client/styles/planner/planner.module.css";
import styles from "@/client/styles/planner/roster.module.css";
import type { RosterProps } from "./types";
import { columns, rosterRows, type SortColumn } from "./rosterRows";

type Props = Omit<RosterProps, "suggestions"> & { open: (player: RaidPlayer) => void };

export default function RosterTable({ players, directory, canManage, busy, mutate, open }: Props): JSX.Element {
    const [sort, setSort] = useState<{ column: SortColumn; descending: boolean }>({ column: "Player", descending: false });
    const members = useMemo(() => new Map(directory.data?.members.map((member) => [member.id, member])), [directory.data]);
    const rows = rosterRows(players, members, sort.column, sort.descending);
    return players.length ? (
        <div className={common.tableScroll}>
            <table className={common.table}>
                <thead>
                    <tr>
                        {columns
                            .filter((column) => canManage || column !== "Discord")
                            .map((column) => (
                                <th
                                    key={column}
                                    scope="col"
                                    aria-sort={
                                        sort.column === column ? (sort.descending ? "descending" : "ascending") : undefined
                                    }
                                >
                                    <button
                                        type="button"
                                        className={styles.sortHeader}
                                        onClick={() =>
                                            setSort({
                                                column,
                                                descending: sort.column === column && !sort.descending,
                                            })
                                        }
                                    >
                                        {column}{" "}
                                        <span aria-hidden="true">
                                            {sort.column === column ? (sort.descending ? "↓" : "↑") : "↕"}
                                        </span>
                                    </button>
                                </th>
                            ))}
                        {canManage && <th>Actions</th>}
                    </tr>
                </thead>
                <tbody>
                    {rows.map(({ player, character, Player, Type, rowSpan, member }) => (
                        <tr key={character.id}>
                            {rowSpan > 0 && <th rowSpan={rowSpan}>{shortenName(Player)}</th>}
                            {canManage && rowSpan > 0 && (
                                <td rowSpan={rowSpan}>
                                    {member ? (
                                        <span className={styles.discordMember} title={memberLabel(member)}>
                                            <img width={24} height={24} src={member.avatar} alt="" />
                                            {member.name}
                                        </span>
                                    ) : player.discordId ? (
                                        directory.loading ? (
                                            "Loading…"
                                        ) : (
                                            "Unavailable member"
                                        )
                                    ) : (
                                        "—"
                                    )}
                                </td>
                            )}
                            <td>
                                <CharacterLabel name={character.name} classId={character.classId} />
                            </td>
                            <td>
                                <RoleIcons roles={character.roles} />
                            </td>
                            <td>{Type}</td>
                            {canManage && rowSpan > 0 && (
                                <td rowSpan={rowSpan}>
                                    <div className={common.actions}>
                                        <button className="button" disabled={busy} onClick={() => open(player)}>
                                            Edit
                                        </button>
                                        {(character.main || rowSpan > 1) && (
                                            <button
                                                className={`button ${common.dangerButton}`}
                                                disabled={busy}
                                                onClick={() => {
                                                    if (
                                                        confirm(`Delete ${mainName(player)} and their attendance entries?`)
                                                    ) {
                                                        mutate("/roster/delete", {
                                                            id: player.id,
                                                            revision: player.revision,
                                                        });
                                                    }
                                                }}
                                            >
                                                Delete
                                            </button>
                                        )}
                                    </div>
                                </td>
                            )}
                        </tr>
                    ))}
                </tbody>
            </table>
        </div>
    ) : (
        <p>No roster players yet.</p>
    );
}
