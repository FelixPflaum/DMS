import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import type { ApplicationEmojiManager } from "discord.js";
import { classIcons, ROLE_ORDER } from "@/shared/planner";
import { classData } from "@/shared/wow";
import type { CharacterRole, ClassId } from "@/shared/wow";

export type SetupEmojis = {
    classes: ReadonlyMap<ClassId, string>;
    roles: ReadonlyMap<CharacterRole, string>;
};

export async function syncSetupEmojis(manager: ApplicationEmojiManager): Promise<SetupEmojis> {
    const root = existsSync("src/client/public/img") ? "src/client/public/img" : "build/client/img";
    const existing = new Map(Array.from((await manager.fetch()).values(), (emoji) => [emoji.name, emoji]));

    async function syncIcon(key: string, path: string): Promise<string> {
        const bytes = await readFile(join(root, path));
        // Discord only allows renaming emojis. Keep old IDs valid for previously posted setups.
        const version = createHash("sha256").update(bytes).digest("hex").slice(0, 8);
        const name = `rp${key}_${version}`;
        const attachment = `data:image/${path.endsWith(".png") ? "png" : "jpeg"};base64,${bytes.toString("base64")}`;
        const emoji = existing.get(name) ?? (await manager.create({ name, attachment }));
        return `<:${name}:${emoji.id}>`;
    }

    const classes = new Map<ClassId, string>();
    for (const id of classIcons) {
        classes.set(id, await syncIcon(String(id), `classicons/class_${classData[id].name.toLowerCase()}.jpg`));
    }
    const roles = new Map<CharacterRole, string>();
    for (const role of ROLE_ORDER) {
        roles.set(role, await syncIcon(`role${role}`, `roleicons/role_${role}.png`));
    }
    return { classes, roles };
}
