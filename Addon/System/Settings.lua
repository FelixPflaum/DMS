---@class AddonEnv
local Env = select(2, ...)

---@enum LogLevel
Env.LogLevel = {
    NORMAL = 1,
    DEBUG = 2,
    VERBOSE = 3,
}

---@class (exact) InvTypeWeightEntry
---@field default number
---@field classOverrides table<integer, number>

---@class (exact) ItemOverrideEntry
---@field disabledCats string[]
---@field weightMult number

---@alias RollType "roll" | "points" | "rollAndPoints"

---@class (exact) ResponseButtonDef
---@field response string
---@field color [number,number,number]
---@field costBaseFixed number
---@field costBasePercent number
---@field minPointsNeeded number
---@field isNeedRoll boolean
---@field rollType RollType
---@field noCompCostBaseFixed number
---@field noCompCostBasePercent number

---@class SettingsTable
local defaultSettings = {
    firstStart = true,
    version = 7,
    logLevel = 1, ---@type LogLevel
    testMode = false,
    autoOpenOnStart = "yes", ---@type "yes"|"ask"|"no"
    autoCloseOnEnd = "no", ---@type "yes"|"ask"|"no"
    autoSwitchToNextItem = false,
    lootAddKeyMod = "DISABLED", ---@type "ALT_LEFTCLICK"|"ALT_RIGHTCLICK"|"DISABLED"
    startPermissions = { -- TODO: use this?
        leader = true,
        masterLooter = true,
        guildRanks = {},
    },
    moreInfoEnabled = true,
    moreInfoItemCount = 8,
    moreInfoTimeframe = 60 * 86400, -- 60 days
    UI = {
        MinimapButton = {},
        SessionWindow = {},
        LootWindow = {},
        ResponseWindow = {},
        DatabaseWindow = {},
        SyncWindow = {},
        TradeWindow = {},
        DistWindow = {},
        DeciderWindow = {},
        DeciderStartWindow = {},
    },
    lootSession = {
        timeout = 90,
        responseCount = 0,
        responseButtons = {}, ---@type ResponseButtonDef[]
        unveilWaitAllRolls = false,
        slotWeights = {}, ---@type table<Enum.InventoryType, InvTypeWeightEntry>
        itemOverrides = {}, ---@type table<integer, ItemOverrideEntry>
    },
    pointDistrib = {
        worldBuffPoints = 1,
        worldBuffPointsMax = 5,
        worldBuffMinDuration = 40,
        baseReadyPoints = 10,
        inRangeReadyPoints = 3,
        inRangeReadyMaxDistance = 100,
        raidCompleteDefaultPoints = 15,
    },
    misc = {
        deciderAutoClose = 5,
        deciderPlaySound = true,
    }
}

---@class (exact) AddonSettingsChangedEmitter
---@field RegisterCallback fun(self:AddonSettingsChangedEmitter, cb:fun(settings:AddonSettings))
---@field Trigger fun(self:AddonSettingsChangedEmitter, settings:AddonSettings)
Env.OnSettingsChange = Env:NewEventEmitter()

---Fills missing entries in table.
---@param inputTable table<string, any>
---@param defaultTable table<string, any>
local function FillMissing(inputTable, defaultTable)
    for k, v in pairs(defaultTable) do
        if type(v) == "table" then
            if inputTable[k] == nil then
                inputTable[k] = {}
            end
            FillMissing(inputTable[k], v)
        elseif inputTable[k] == nil then
            inputTable[k] = v
        end
    end
end

---Update settings table if neccessary.
local function UpdateSettings()
    --TODO: this is a dev placeholder
    if DMS_Settings.version ~= defaultSettings.version then
        DMS_Settings = defaultSettings
    end
end

--- Setup SV tables, check settings and setup settings menu
Env:OnAddonLoaded(function()
    if DMS_Settings == nil then
        DMS_Settings = defaultSettings
    else
        UpdateSettings()
        FillMissing(DMS_Settings, defaultSettings)
    end

    ---@class (exact) AddonSettings : SettingsTable
    Env.settings = DMS_Settings

    Env.OnSettingsChange:Trigger(Env.settings)
end)
