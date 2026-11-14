import { inflate, inflateRaw } from "node:zlib";
import { TextDecoder } from "node:util";
import type { AddonProfessionExport } from "@/shared/types";

const MAX_EXPORT_LENGTH = 256 * 1024;
const EXPORT_PREFIX = "DMSPE";

function decompress(data: Buffer, raw: boolean): Promise<Buffer> {
    return new Promise((resolve, reject) => {
        // Bound the inflated data as well as the HTTP body size.
        (raw ? inflateRaw : inflate)(data, { maxOutputLength: MAX_EXPORT_LENGTH }, (error, result) => {
            if (error) reject(error);
            else resolve(result);
        });
    });
}

export function parseProfessionUint(value: unknown, allowZero = false): number | undefined {
    if (typeof value !== "string" || !/^\d+$/.test(value)) return;
    const number = Number(value);
    if (!Number.isInteger(number) || number < (allowZero ? 0 : 1) || number > 0xffffffff) return;
    return number;
}

export async function parseProfessionExport(input: unknown): Promise<{ data?: AddonProfessionExport; error?: string }> {
    if (typeof input !== "string" || input.length > MAX_EXPORT_LENGTH) {
        return { error: "Expected an addon export string of at most 256 KiB." };
    }

    if (!input.startsWith(EXPORT_PREFIX)) {
        return { error: "Not a profession export string." };
    }

    const encoded = input.substring(EXPORT_PREFIX.length).trim();
    if (!/^[A-Za-z0-9+/]+={0,2}$/.test(encoded) || (encoded.includes("=") && encoded.length % 4 !== 0)) {
        return { error: "Invalid base64 export." };
    }
    const compressed = Buffer.from(encoded, "base64");
    if (compressed.toString("base64").replace(/=+$/, "") !== encoded.replace(/=+$/, "")) {
        return { error: "Invalid base64 export." };
    }

    let decoded: string;
    try {
        let inflated: Buffer;
        try {
            // Existing addon exports use raw DEFLATE; also accept a zlib-wrapped stream.
            inflated = await decompress(compressed, true);
        } catch {
            inflated = await decompress(compressed, false);
        }
        decoded = new TextDecoder("utf-8", { fatal: true }).decode(inflated);
    } catch {
        return { error: "Invalid or oversized deflated export." };
    }

    const fields = decoded.split(":");
    if (fields.length !== 4) return { error: "Expected character_name:skill_line_id:skill_level:spell_ids." };
    const [characterName, skillLine, level, recipes] = fields;
    if (
        !characterName ||
        characterName.trim() !== characterName ||
        [...characterName].length > 30 ||
        /[\u0000-\u001f\u007f,]/.test(characterName)
    ) {
        return { error: "Invalid character name; expected 1 to 30 characters." };
    }
    const skillLineId = parseProfessionUint(skillLine);
    const skillLevel = parseProfessionUint(level, true);
    if (skillLineId === undefined || skillLevel === undefined) {
        return { error: "Invalid profession ID or skill level; expected unsigned integers." };
    }
    const recipeSpellIds = new Set<number>();
    if (recipes) {
        for (const recipe of recipes.split(",")) {
            const id = parseProfessionUint(recipe);
            if (id === undefined) return { error: "Invalid recipe spell ID; expected positive unsigned integers." };
            recipeSpellIds.add(id);
        }
    }
    return { data: { characterName, skillLineId, skillLevel, recipeSpellIds: [...recipeSpellIds] } };
}
