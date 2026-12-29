import { BENCH_START, GROUP_SIZE, type RaidSetup } from "@/shared/planner";

export type ExportFormat = "sheet" | "comma" | "lines";

export function setupExportText(setup: RaidSetup, format: ExportFormat, includeBench: boolean): string {
    const slots = [...setup.slots].sort((a, b) => a.position - b.position);
    const bench = includeBench ? slots.filter((slot) => slot.position >= BENCH_START).map((slot) => slot.name) : [];
    if (format === "sheet") return setupSheetText(setup, bench);

    const members = slots.filter((slot) => slot.position < setup.groupCount * GROUP_SIZE).map((slot) => slot.name);
    const separator = format === "comma" ? ", " : "\n";
    return [members, bench]
        .filter((names) => names.length)
        .map((names) => names.join(separator))
        .join(format === "comma" ? "\n" : "\n\n");
}

export function setupSheetText({ groupCount, slots }: RaidSetup, bench: string[] = []): string {
    const names = new Map(slots.map(({ position, name }) => [position, name]));
    const rows = [];
    for (let rowNum = 0; rowNum < Math.max(GROUP_SIZE, bench.length); rowNum++) {
        const row = [];
        for (let groupNum = 0; groupNum < groupCount; groupNum++) {
            row.push(rowNum < GROUP_SIZE ? (names.get(groupNum * GROUP_SIZE + rowNum) ?? "") : "");
        }
        if (bench.length) row.push(bench[rowNum] ?? "");
        rows.push(row);
    }
    // Keep each character in one text cell even if a roster name contains spreadsheet syntax.
    const cell = (name: string) => name.replace(/[\t\r\n]/g, " ").replace(/^(?=\s*[=+@-])/, "'");
    return rows.map((row) => row.map(cell).join("\t")).join("\n");
}
