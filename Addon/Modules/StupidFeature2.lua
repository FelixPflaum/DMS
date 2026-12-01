---@class AddonEnv
local Env = select(2, ...)

-- Now this is really stupid, but imagine the possibilities!

local Guild = Env.Guild
-- TODO: move to guild?
local PERMISSION = 64

Env.Net:Register("DMSTTS", function(channel, sender, opcode, data, recvSize)
    local senderHasPerm = Guild:CheckPerm(sender, "PERM", PERMISSION)

    Env:PrintDebug("Received DMSTTS", sender, opcode, data, tostring(senderHasPerm))

    if not senderHasPerm then
        return
    end

    if Env.IS_FOREVER then
        C_VoiceChat.SpeakText(0, data, 1, 100)
    else
        -- This is the pre DF version in era/anniversary as of now.
        -- VoiceID: voice 0 should be locale default
        -- Text
        -- Destination: 1 = local playback
        -- Speed: 0 = default
        -- Volume
        C_VoiceChat.SpeakText(0, data, 1, 0, 100)
    end
end)

Env:RegisterSlashCommand("tts", "", function(args)
    if #args < 2 then
        Env:PrintError("Not enough arguments.")
        return
    end

    local target = Env.IS_FOREVER and args[1] .. " " .. args[2] or args[1]
    local text = Env.IS_FOREVER and table.concat(args, " ", 3) or table.concat(args, " ", 2)
    Env.Net:SendWhisper("DMSTTS", target, 1, "NORMAL", text)
end)
