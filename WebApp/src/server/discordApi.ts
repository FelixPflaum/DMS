import { getConfig } from "./config";
import { Logger } from "./Logger";
import type { APIGuildMember, APIRole } from "discord.js";

const API_URL = "https://discord.com/api/v10";
const logger = new Logger("Discord API");

/** Check membership and role names in the same allowed guild using the bot token. */
export const getAllowedDiscordMember = async (
    userId: string,
    serverIds: string[],
    allowedRoles: string[]
): Promise<{ allowed: boolean; userName?: string } | false> => {
    if (!serverIds.length || !allowedRoles.length) return { allowed: false };
    const headers = { Authorization: `Bot ${getConfig().discordBotToken}` };

    try {
        for (const serverId of serverIds) {
            const memberRes = await fetch(`${API_URL}/guilds/${serverId}/members/${userId}`, { headers });
            if (memberRes.status === 404) continue;
            if (!memberRes.ok) throw new Error(`Discord member lookup failed with status ${memberRes.status}.`);
            const member: APIGuildMember = await memberRes.json();

            const rolesRes = await fetch(`${API_URL}/guilds/${serverId}/roles`, { headers });
            if (!rolesRes.ok) throw new Error(`Discord role lookup failed with status ${rolesRes.status}.`);
            const roles: APIRole[] = await rolesRes.json();
            // Every member also has the guild's @everyone role, which is omitted from member.roles.
            if (
                roles.some(
                    (role) => (role.id === serverId || member.roles.includes(role.id)) && allowedRoles.includes(role.name)
                )
            ) {
                return { allowed: true, userName: member.nick ?? member.user.global_name ?? member.user.username };
            }
        }
        return { allowed: false };
    } catch (error) {
        logger.logError("Failed to check Discord registration eligibility.", error);
        return false;
    }
};

/**
 * Do a discord oauth token request.
 * @param reqParams The requst parameters.
 * @returns Resolves to fetch response.
 */
function doTokenRequest(reqParams: Record<string, string>): Promise<globalThis.Response> {
    const cfg = getConfig();
    return fetch(API_URL + "/oauth2/token", {
        method: "POST",
        headers: {
            "Content-Type": "application/x-www-form-urlencoded",
        },
        body: new URLSearchParams({
            ...reqParams,
            client_id: cfg.discordClientId,
            client_secret: cfg.discordClientSecret,
        }),
    });
}

type DiscordUserData = {
    id: string;
    userName: string;
};

/**
 * Get discird user data from oauth redirect code.
 * @param code The oauth2 redirect code.
 * @returns
 */
export const getUserDataFromOauthCode = async (code: string): Promise<DiscordUserData | false> => {
    const tokenResult = await doTokenRequest({
        redirect_uri: getConfig().discordRedirectUrl,
        code: code,
        grant_type: "authorization_code",
    });

    if (tokenResult.status != 200) {
        try {
            if (tokenResult.status == 400) {
                const data = await tokenResult.text();
                logger.logError(`Status ${tokenResult.status} on discord oauth request.`, data);
            }
        } catch (error) {
            logger.logError(`Status ${tokenResult.status} on discord oauth request.`);
        }
        return false;
    }

    const tokenData = await tokenResult.json();
    const accessToken: string = tokenData.access_token;

    const userResult = await fetch(API_URL + "/users/@me", {
        method: "GET",
        headers: { Authorization: `Bearer ${accessToken}` },
    });

    if (userResult.status != 200) {
        try {
            if (userResult.status == 400) {
                const data = await userResult.text();
                logger.logError(`Status ${userResult.status} on discord user request.`, data);
            }
        } catch (error) {
            logger.logError(`Status ${userResult.status} on discord user request.`);
        }
        return false;
    }

    const userData = await userResult.json();
    const id: string = userData.id;
    const userName: string = userData.global_name ?? userData.username;

    return {
        id,
        userName,
    };
};
