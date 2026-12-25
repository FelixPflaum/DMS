import { GROUP_SIZE, type RaidSetup } from "@/shared/planner";

export function setupSheetText({ groupCount, slots }: RaidSetup): string {
    const names = new Map(slots.map(({ position, name }) => [position, name]));
    const rows = [];
    for (let rowNum = 0; rowNum < GROUP_SIZE; rowNum++) {
        const row = [];
        for (let groupNum = 0; groupNum < groupCount; groupNum++) {
            row.push(names.get(groupNum * GROUP_SIZE + rowNum) ?? "");
        }
        rows.push(row);
    }
    // Keep each character in one text cell even if a roster name contains spreadsheet syntax.
    const cell = (name: string) => name.replace(/[\t\r\n]/g, " ").replace(/^(?=\s*[=+@-])/, "'");
    return rows.map((row) => row.map(cell).join("\t")).join("\n");
}
