import type {
    ApplicationCommandOptionChoiceData,
    AutocompleteInteraction,
    ChatInputCommandInteraction,
    CacheType,
} from "discord.js";
import { escapeMarkdown } from "discord.js";
import { BotCommandBase } from "./BotCommandBase";
import { getProfessionRecipeNames, searchProfessionRecipes } from "../database/tableFunctions/professions";
import type { ApiProfessionRecipeEntry } from "@/shared/types";
import { getConfig } from "../config";

const commandProfessions = [
    { skillLineId: 171, professionName: "Alchemy" },
    { skillLineId: 164, professionName: "Blacksmithing" },
    { skillLineId: 185, professionName: "Cooking" },
    { skillLineId: 333, professionName: "Enchanting" },
    { skillLineId: 202, professionName: "Engineering" },
    //{ skillLineId: 356, professionName: "Fishing" },
    //{ skillLineId: 182, professionName: "Herbalism" },
    { skillLineId: 165, professionName: "Leatherworking" },
    { skillLineId: 186, professionName: "Mining" },
    //{ skillLineId: 393, professionName: "Skinning" },
    { skillLineId: 197, professionName: "Tailoring" },
];

function formatRecipeResults(professionName: string, recipes: ApiProfessionRecipeEntry[], search: string): string[] {
    const defaultLocale = getConfig().professionDataLocales[0];
    const title = `**${escapeMarkdown(professionName)} Recipes**`;
    const pages: string[] = [];
    let page = title;
    const appendBlock = (block: string): void => {
        if (page.length + block.length + 2 > 1900) {
            pages.push(page);
            page = title;
        }
        page += "\n\n" + block;
    };
    for (const recipe of recipes) {
        const name =
            Object.values(recipe.names).find((name) => name.toLowerCase().includes(search.toLowerCase())) ??
            recipe.names[defaultLocale];
        const heading = `**${escapeMarkdown(name ?? `Spell ${recipe.recipeSpellId}`)}** (spell ${recipe.recipeSpellId})`;
        const characters = [...recipe.characters].sort(
            (a, b) => a.characterName.localeCompare(b.characterName) || a.userId.localeCompare(b.userId)
        );
        const lines = characters.length
            ? characters.map((character) => `- ${escapeMarkdown(character.characterName)}`)
            : ["- No known characters."];
        let block = heading;
        for (const line of lines) {
            if (block.length + 1 + line.length > 1700) {
                appendBlock(block);
                block = heading + " (continued)";
            }
            block += "\n" + line;
        }
        appendBlock(block);
    }
    if (page !== title) pages.push(page);
    return pages;
}

export class RecipeCommand extends BotCommandBase {
    private autocompleteCache = new Map<number, Map<number, string[]>>();

    constructor() {
        super("recipes", "Search for recipes and who can craft them.");
        for (const profession of commandProfessions) {
            this.commandBuilder.addSubcommand((subcommand) =>
                subcommand
                    .setName(profession.professionName.toLowerCase())
                    .setDescription(`Search ${profession.professionName} recipes and their known crafters.`)
                    .addStringOption((option) =>
                        option
                            .setName("search")
                            .setDescription("Search recipe names or select a recipe from the suggestions.")
                            .setRequired(true)
                            .setMinLength(1)
                            .setMaxLength(100)
                            .setAutocomplete(true)
                    )
            );
        }
    }

    async init(): Promise<boolean> {
        try {
            const result = await getProfessionRecipeNames(commandProfessions.map((profession) => profession.skillLineId));
            if (result.isError) throw new Error("Could not load recipe names from the database.");
            const cache = new Map<number, Map<number, string[]>>();
            for (const row of result.rows) {
                if (!row.recipe_spell_name) continue;
                let recipes = cache.get(row.skill_line_id);
                if (!recipes) {
                    recipes = new Map();
                    cache.set(row.skill_line_id, recipes);
                }
                let names = recipes.get(row.recipe_spell_id);
                if (!names) {
                    names = [];
                    recipes.set(row.recipe_spell_id, names);
                }
                if (!names.includes(row.recipe_spell_name)) names.push(row.recipe_spell_name);
            }
            this.autocompleteCache = cache;
            this.logger.log(`Loaded ${result.rows.length} recipe names for autocomplete.`);
            return true;
        } catch (error) {
            this.logger.logError("Could not initialize recipe autocomplete cache.", error);
            return false;
        }
    }

    async autocomplete(interaction: AutocompleteInteraction): Promise<void> {
        const choices: ApplicationCommandOptionChoiceData<string>[] = [];
        try {
            const profession = commandProfessions.find(
                (profession) => profession.professionName.toLowerCase() === interaction.options.getSubcommand(false)
            );
            const focused = interaction.options.getFocused(true);
            if (profession && focused.name === "search" && typeof focused.value === "string") {
                const query = focused.value.trim().toLowerCase();
                const matches: { name: string; spellId: number; rank: number }[] = [];
                for (const [spellId, names] of this.autocompleteCache.get(profession.skillLineId) ?? []) {
                    const matchingNames = names
                        .filter((name) => name.toLowerCase().includes(query) || String(spellId) === query)
                        .sort(
                            (a, b) =>
                                Number(b.toLowerCase().startsWith(query)) - Number(a.toLowerCase().startsWith(query)) ||
                                a.localeCompare(b)
                        );
                    const name = matchingNames[0];
                    if (name)
                        matches.push({
                            name,
                            spellId,
                            rank: name.toLowerCase() === query ? 0 : name.toLowerCase().startsWith(query) ? 1 : 2,
                        });
                }
                matches.sort((a, b) => a.rank - b.rank || a.name.localeCompare(b.name) || a.spellId - b.spellId);
                for (const match of matches.slice(0, 25)) {
                    const suffix = ` (${match.spellId})`;
                    const nameLimit = 100 - suffix.length;
                    const name =
                        match.name.length <= nameLimit
                            ? match.name
                            : match.name.slice(0, nameLimit - 3).replace(/[\uD800-\uDBFF]$/, "") + "...";
                    choices.push({
                        name: name + suffix,
                        value: String(match.spellId),
                    });
                }
            }
        } catch (error) {
            this.logger.logError("Could not search recipe autocomplete cache.", error);
        }
        try {
            await interaction.respond(choices);
        } catch (error) {
            this.logger.logError("Could not respond to recipe autocomplete.", error);
        }
    }

    async execute(interaction: ChatInputCommandInteraction<CacheType>): Promise<void> {
        try {
            await interaction.deferReply({ ephemeral: true });
        } catch (error) {
            this.logger.logError("Could not defer recipe search reply.", error);
            return;
        }
        try {
            const profession = commandProfessions.find(
                (profession) => profession.professionName.toLowerCase() === interaction.options.getSubcommand(false)
            );
            const search = interaction.options.getString("search", true).trim();
            if (!profession || !search || search.length > 100) {
                await this.replyError(interaction, "Choose a profession and enter a recipe name or spell ID.");
                return;
            }
            const result = await searchProfessionRecipes(profession.skillLineId, search);
            if (result.isError) {
                await this.replyError(interaction, "Could not search recipes. Please try again later.");
                return;
            }
            if (!result.rows.length) {
                await this.interactionReply(interaction, "No matching recipes found.");
                return;
            }
            const pages = formatRecipeResults(profession.professionName, result.rows.slice(0, 10), search);
            await interaction.editReply({ content: pages[0], allowedMentions: { parse: [] } });
            for (const content of pages.slice(1)) {
                await interaction.followUp({ content, ephemeral: true, allowedMentions: { parse: [] } });
            }
        } catch (error) {
            this.logger.logError("Could not send recipe search results.", error);
            await this.replyError(interaction, "Could not search recipes. Please try again later.");
        }
    }
}
