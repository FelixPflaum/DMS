import type { ChatInputCommandInteraction, CacheType } from "discord.js";
import { EmbedBuilder, escapeMarkdown } from "discord.js";
import type { ApiProfessionListEntry } from "@/shared/types";
import { BotCommandBase } from "./BotCommandBase";
import { getProfessionList } from "../database/tableFunctions/professions";

function createOverviewEmbeds(professions: ApiProfessionListEntry[]): EmbedBuilder[] {
    const embeds: EmbedBuilder[] = [];
    const newEmbed = () =>
        new EmbedBuilder()
            .setTitle("Guild Professions")
            .setDescription("Characters with imported profession data and their skill levels.")
            .setColor(0x4977a8);
    let embed = newEmbed();

    const addField = (name: string, value: string): void => {
        // Reserve space below Discord's 6000-character limit for the page footer.
        if ((embed.data.fields?.length ?? 0) >= 25 || embed.length + name.length + value.length > 5500) {
            embeds.push(embed);
            embed = newEmbed();
        }
        embed.addFields({ name, value, inline: false });
    };

    const sortedProfessions = [...professions].sort(
        (a, b) => a.skillLineName.localeCompare(b.skillLineName) || a.skillLineId - b.skillLineId
    );
    for (const profession of sortedProfessions) {
        const name = escapeMarkdown(profession.skillLineName);
        const characters = [...profession.characters].sort(
            (a, b) => a.characterName.localeCompare(b.characterName) || a.userId.localeCompare(b.userId)
        );
        if (characters.length === 0) {
            continue;
        }
        const lines = characters.map(
            (character) => `• **${escapeMarkdown(character.characterName)}** (skill ${character.skillLevel})`
        );

        let value = "";
        let fieldName = name;
        for (const line of lines) {
            if (value && value.length + 1 + line.length > 1024) {
                addField(fieldName, value);
                fieldName = `${name} (continued)`;
                value = "";
            }
            value += (value ? "\n" : "") + line;
        }
        addField(fieldName, value);
    }
    if (embed.data.fields?.length) embeds.push(embed);
    for (const [index, page] of embeds.entries()) {
        page.setFooter({ text: `Page ${index + 1} of ${embeds.length} · Imported profession data` });
    }
    return embeds;
}

export class ProfessionCommand extends BotCommandBase {
    constructor() {
        super("professions", "Get profession overview.");
    }

    async execute(interaction: ChatInputCommandInteraction<CacheType>): Promise<void> {
        try {
            await interaction.deferReply({ ephemeral: true });
        } catch (error) {
            this.logger.logError("Could not defer profession overview reply.", error);
            return;
        }

        try {
            const result = await getProfessionList();
            if (result.isError) {
                await this.replyError(interaction, "Could not load profession data. Please try again later.");
                return;
            }
            if (!result.rows.length) {
                await this.interactionReply(interaction, "No profession data is available yet.");
                return;
            }

            const embeds = createOverviewEmbeds(result.rows);
            if (!embeds.length) {
                await this.interactionReply(interaction, "No characters have imported professions yet.");
                return;
            }
            await interaction.editReply({ embeds: [embeds[0]], allowedMentions: { parse: [] } });
            for (const embed of embeds.slice(1)) {
                await interaction.followUp({ embeds: [embed], ephemeral: true, allowedMentions: { parse: [] } });
            }
        } catch (error) {
            this.logger.logError("Could not send profession overview.", error);
            await this.replyError(interaction, "Could not load profession data. Please try again later.");
        }
    }
}
