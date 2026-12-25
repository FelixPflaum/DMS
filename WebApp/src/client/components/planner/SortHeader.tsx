import common from "@/client/styles/planner/planner.module.css";

export type SortState<Column extends string> = { column: Column; descending: boolean };

type Props<Column extends string> = {
    column: Column;
    sort: SortState<Column>;
    onChange: (sort: SortState<Column>) => void;
};

export default function SortHeader<Column extends string>({ column, sort, onChange }: Props<Column>): JSX.Element {
    const active = sort.column === column;
    return (
        <th scope="col" aria-sort={active ? (sort.descending ? "descending" : "ascending") : undefined}>
            <button
                type="button"
                className={common.sortHeader}
                aria-label={column}
                title={`Sort by ${column.toLowerCase()}`}
                onClick={() => onChange({ column, descending: active && !sort.descending })}
            >
                {column === "Class" ? "📜" : column}{" "}
                <span aria-hidden="true">{active ? (sort.descending ? "↓" : "↑") : "↕"}</span>
            </button>
        </th>
    );
}
