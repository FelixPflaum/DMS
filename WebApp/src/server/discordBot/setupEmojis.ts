import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import type { ApplicationEmojiManager } from "discord.js";
import { characterSpecs, classData } from "@/shared/wow";

export type SetupEmojis = {
    specs: ReadonlyMap<number, string>;
};

export async function syncSetupEmojis(manager: ApplicationEmojiManager): Promise<SetupEmojis> {
    const root = existsSync("src/client/public/img") ? "src/client/public/img" : "build/client/img";
    const existing = new Map(Array.from((await manager.fetch()).values(), (emoji) => [emoji.name, emoji]));

    const specs = new Map<number, string>();
    for (const spec of characterSpecs) {
        // Holy, Protection and Restoration have different icons depending on the class.
        const shared = characterSpecs.some((other) => other.name === spec.name && other.class !== spec.class);
        const name = (shared ? `${spec.name}_${classData[spec.class].name}` : spec.name).replace(/\s+/g, "_");
        let emoji = existing.get(name);
        if (!emoji) {
            const bytes = await readFile(join(root, "specicons", `spec_${spec.specId}.jpg`));
            emoji = await manager.create({ name, attachment: `data:image/jpeg;base64,${bytes.toString("base64")}` });
        }
        specs.set(spec.specId, `<:${name}:${emoji.id}>`);
    }
    return { specs };
}
