---@type string
local addonName = select(1, ...)
---@class AddonEnv
local Env = select(2, ...)

local L = Env:GetLocalization()

local function OnClick(_, button)
    if button == "LeftButton" then
        if IsShiftKeyDown() then
            Env.UI.ShowConfigWindow()
        else
            Env.UI.ShowSessionWindow()
        end
    elseif button == "RightButton" then
        if IsShiftKeyDown() then
            Env.UI.ShowDatabaseWindow()
        else
            Env.UI.ShowDistributionWindow()
        end
    end
end

local function OnTooltipShow(tooltip)
    tooltip:AddLine(addonName)
    tooltip:AddDoubleLine(L["Left click"], L["Opens session window if a session is running."])
    tooltip:AddDoubleLine(L["Shift + Left click"], L["Opens the config window."])
    tooltip:AddDoubleLine(L["Right click"], L["Show point distribution window."])
    tooltip:AddDoubleLine(L["Shift + Right click"], L["Show database window."])
end

Env:OnAddonLoaded(function()
    local launcher = LibStub("LibDataBroker-1.1"):NewDataObject(addonName, {
        type = "launcher",
        label = addonName,
        icon = Env.UI.GetImagePath("logo.png"),
        OnClick = OnClick,
        OnTooltipShow = OnTooltipShow,
    })
    LibStub("LibDBIcon-1.0"):Register(addonName, launcher, Env.settings.UI.MinimapButton)
end)
