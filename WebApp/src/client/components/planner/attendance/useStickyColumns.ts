import { useLayoutEffect, useRef } from "react";

export function useStickyColumns(hasDays: boolean): React.RefObject<HTMLTableElement> {
    const tableRef = useRef<HTMLTableElement>(null);
    useLayoutEffect(() => {
        const table = tableRef.current;
        if (!table) return;
        const [classHeader, player, attendance] = table.rows[0].cells;
        const updateOffsets = () => {
            const classWidth = classHeader.getBoundingClientRect().width;
            const playerWidth = player.getBoundingClientRect().width;
            const attendanceWidth = attendance.getBoundingClientRect().width;
            table.style.setProperty("--player-left", `${classWidth}px`);
            table.style.setProperty("--attendance-left", `${classWidth + playerWidth}px`);
            table.style.setProperty("--bench-left", `${classWidth + playerWidth + attendanceWidth}px`);
        };
        updateOffsets();
        const observer = new ResizeObserver(updateOffsets);
        observer.observe(classHeader);
        observer.observe(player);
        observer.observe(attendance);
        return () => observer.disconnect();
    }, [hasDays]);
    return tableRef;
}
