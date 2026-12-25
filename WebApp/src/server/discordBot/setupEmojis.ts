import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import type { ApplicationEmojiManager } from "discord.js";
import { classIcons, raidRoles } from "@/shared/planner";
import type { RaidRole } from "@/shared/planner";
import { classData } from "@/shared/wow";
import type { ClassId } from "@/shared/wow";

export type SetupEmojis = ReadonlyMap<ClassId | RaidRole, string>;

export async function syncSetupEmojis(manager: ApplicationEmojiManager): Promise<SetupEmojis> {
    const root = existsSync("src/client/public/img") ? "src/client/public/img" : "build/client/img";
    const existing = new Map(Array.from((await manager.fetch()).values(), (emoji) => [emoji.name, emoji]));
    const icons = new Map<ClassId | RaidRole, string>();
    for (const key of [...classIcons, ...raidRoles]) {
        const path =
            typeof key === "number"
                ? `classicons/class_${classData[key].name.toLowerCase()}.jpg`
                : `roleicons/role_${key}_transparent.png`;
        const bytes = await readFile(join(root, path));
        // Discord only allows renaming emojis. Keep old IDs valid for previously posted setups.
        const version = createHash("sha256").update(bytes).digest("hex").slice(0, 8);
        const name = `rp${key}_${version}`;
        const attachment = `data:image/${path.endsWith(".png") ? "png" : "jpeg"};base64,${bytes.toString("base64")}`;
        const emoji = existing.get(name) ?? (await manager.create({ name, attachment }));
        icons.set(key, `<:${name}:${emoji.id}>`);
    }
    return icons;
}
