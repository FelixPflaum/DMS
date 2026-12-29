---@type string
local addonName = select(1, ...)
---@class AddonEnv
local Env = select(2, ...)

local L = Env:GetLocalization()
local AceConfigRegistry = LibStub("AceConfigRegistry-3.0")
local AceConfigDialog = LibStub("AceConfigDialog-3.0")
local GetImagePath = Env.UI.GetImagePath

---Create "spacer" for config table using a width 0 image.
---@param order integer
local function MakeHackySpacer(order)
    return {
        order = order,
        type = "description",
        name = "",
        image = GetImagePath("icon_die_trans80.png"),
        imageWidth = 0.01, -- Hacky spacer...
        imageHeight = 20,
    }
end

local function ValidateWeight(_, value)
    local weight = tonumber(value)
    if weight and weight >= 0 and weight < math.huge then return true end
    return L["Enter a non-negative percentage."]
end

local function CreateSlotWeightOptions(order, OptionChanged)
    local selectedSlot = Enum.InventoryType.IndexHeadType
    local slots = {}
    for key, slot in pairs(Enum.InventoryType) do
        local name = C_Item.GetItemInventorySlotInfo(slot)
        slots[slot] = name and name ~= "" and name or key
    end
    -- Robes have their own weight even though they equip in the chest slot.
    if Enum.InventoryType.IndexRobeType then
        slots[Enum.InventoryType.IndexRobeType] = L["Robe"]
    end

    local function GetWeight()
        return Env.settings.lootSession.slotWeights[selectedSlot]
    end

    local function EditWeight()
        local weight = GetWeight()
        if not weight then
            weight = { default = 100, classOverrides = {} }
            Env.settings.lootSession.slotWeights[selectedSlot] = weight
        end
        return weight
    end

    local args = {
        slot = {
            order = 1,
            type = "select",
            name = L["Inventory Slot"],
            values = slots,
            get = function() return selectedSlot end,
            set = function(_, value) selectedSlot = value end,
        },
        defaultWeight = {
            order = 2,
            type = "input",
            name = L["Default Weight (%)"],
            desc = L["100% uses the base point cost."],
            validate = ValidateWeight,
            get = function()
                local weight = GetWeight()
                return tostring(weight and weight.default or 100)
            end,
            set = function(_, value)
                EditWeight().default = tonumber(value)
                OptionChanged()
            end,
        },
        resetSlot = {
            order = 3,
            type = "execute",
            name = L["Reset Slot Weights"],
            disabled = function() return GetWeight() == nil end,
            func = function()
                Env.settings.lootSession.slotWeights[selectedSlot] = nil
                OptionChanged()
            end,
        },
        classOverrides = {
            order = 4,
            type = "group",
            inline = true,
            name = L["Class Weights (%)"],
            args = {},
        },
    }
    for index = 1, GetNumClasses() do
        local className, _, classId = GetClassInfo(index)
        if classId then
            args.classOverrides.args["class" .. classId] = {
                order = index,
                type = "input",
                name = className,
                desc = L["Leave blank to use the default slot weight."],
                validate = function(info, value)
                    if value:match("^%s*$") then return true end
                    return ValidateWeight(info, value)
                end,
                get = function()
                    local weight = GetWeight()
                    return tostring(weight and weight.classOverrides[classId] or "")
                end,
                set = function(_, value)
                    local override = tonumber(value)
                    local weight = override and EditWeight() or GetWeight()
                    if weight then
                        weight.classOverrides[classId] = override
                        OptionChanged()
                    end
                end,
            }
        end
    end

    return { order = order, type = "group", name = L["Slot Weights"], args = args }
end

local function CreateItemOverrideOptions(order, OptionChanged)
    local selectedItem

    local function ParseItemId(value)
        local itemId = tonumber(value:match("^%s*(%d+)%s*$")) or Env.Item.GetIdFromLink(value)
        if itemId and itemId > 0 and itemId <= 2147483647 then return itemId end
    end

    local function GetOverride()
        return Env.settings.lootSession.itemOverrides[selectedItem]
    end

    return {
        order = order,
        type = "group",
        name = L["Item Overrides"],
        args = {
            addItem = {
                order = 1,
                type = "input",
                name = L["Add Item"],
                desc = L["Enter an item ID or paste an item link."],
                validate = function(_, value)
                    return ParseItemId(value) ~= nil or L["Enter a valid item ID or item link."]
                end,
                get = function() return "" end,
                set = function(_, value)
                    selectedItem = ParseItemId(value)
                    local overrides = Env.settings.lootSession.itemOverrides
                    if not overrides[selectedItem] then
                        overrides[selectedItem] = { weightMult = 100, disabledCats = {} }
                        OptionChanged()
                    end
                end,
            },
            item = {
                order = 2,
                type = "select",
                name = L["Item"],
                values = function()
                    local items = {}
                    for itemId in pairs(Env.settings.lootSession.itemOverrides) do
                        local name = C_Item.GetItemInfo(itemId)
                        items[itemId] = name and ("%s (%d)"):format(name, itemId) or tostring(itemId)
                    end
                    return items
                end,
                get = function() return selectedItem end,
                set = function(_, value) selectedItem = value end,
            },
            removeItem = {
                order = 3,
                type = "execute",
                name = L["Remove Override"],
                disabled = function() return GetOverride() == nil end,
                func = function()
                    Env.settings.lootSession.itemOverrides[selectedItem] = nil
                    selectedItem = nil
                    OptionChanged()
                end,
            },
            weightMult = {
                order = 4,
                type = "input",
                name = L["Item Weight (%)"],
                hidden = function() return GetOverride() == nil end,
                validate = ValidateWeight,
                get = function() return tostring(GetOverride().weightMult) end,
                set = function(_, value)
                    GetOverride().weightMult = tonumber(value)
                    OptionChanged()
                end,
            },
            disabledCats = {
                order = 5,
                type = "multiselect",
                name = L["Disabled Responses"],
                hidden = function() return GetOverride() == nil end,
                values = function()
                    local categories = {}
                    local settings = Env.settings.lootSession
                    for index = 1, settings.responseCount do
                        local name = settings.responseButtons[index].response
                        categories[name] = name
                    end
                    for _, name in ipairs(GetOverride().disabledCats) do
                        categories[name] = name
                    end
                    return categories
                end,
                get = function(_, name)
                    return tIndexOf(GetOverride().disabledCats, name) ~= nil
                end,
                set = function(_, name, disabled)
                    local categories = GetOverride().disabledCats
                    local index = tIndexOf(categories, name)
                    if disabled and not index then
                        table.insert(categories, name)
                    elseif not disabled and index then
                        table.remove(categories, index)
                    else
                        return
                    end
                    OptionChanged()
                end,
            },
        },
    }
end

local function CreateOptionTable()
    local MAX_RESPONSE_BUTTONS = 8
    local ORDER_LAST_RESPONSE_BUTTON = 100

    local OptionChanged = function()
        Env:PrintDebug("Settings tab OptionChanged()")
        Env.OnSettingsChange:Trigger(Env.settings)
    end

    local optionTable = {
        type = "group",
        get = function(info)
            return Env.settings[info[#info]]
        end,
        set = function(info, val)
            ---@diagnostic disable-next-line: no-unknown
            Env.settings[info[#info]] = val
            OptionChanged()
        end,
        args = {
            generalGroup = {
                order = 100,
                type = "group",
                name = L["General"],
                args = {
                    autoOpenOnStart = {
                        order = 1,
                        name = L["Automatically open"],
                        desc = L["Open the session window automatically when a session starts, or ask with a dialog box."],
                        type = "select",
                        width = 0.75,
                        values = {
                            ["yes"] = L["Yes"],
                            ["no"] = L["No"],
                            ["ask"] = L["Always ask"],
                        }
                    },
                    autoCloseOnEnd = {
                        order = 2,
                        name = L["Automatically close"],
                        desc = L["Close the session window automatically when a session ends, or ask with a dialog box."],
                        type = "select",
                        width = 0.75,
                        values = {
                            ["yes"] = L["Yes"],
                            ["no"] = L["No"],
                            ["ask"] = L["Always ask"],
                        }
                    },
                    lootAddKeyMod = {
                        order = 3,
                        name = L["Add items by click"],
                        desc = L["Set if and how items are added to a session by clicking them from inventory."],
                        type = "select",
                        width = 0.75,
                        values = {
                            ["DISABLED"] = L["Disabled"],
                            ["ALT_LEFTCLICK"] = L["Alt + Leftclick"],
                            ["ALT_RIGHTCLICK"] = L["Alt + Rightclick"],
                        }
                    },
                    autoSwitchToNextItem = {
                        order = 4,
                        name = L["Automatically switch to next"],
                        desc = L["Automatically switch to next unawarded item if the currently selected one is awarded."],
                        width = 1.5,
                        type = "toggle",
                    },
                    spacerMoreInfo = MakeHackySpacer(9),
                    headerMoreInfo = {
                        order = 10,
                        type = "header",
                        name = L["More Info Panel"]
                    },
                    desctMoreInfo = {
                        order = 11,
                        type = "description",
                        name = L["Panel that shows the recent loot history of players in loot session window on mouseover."]
                    },
                    moreInfoEnabled = {
                        order = 12,
                        name = L["Enable"],
                        width = 0.5,
                        type = "toggle",
                    },
                    moreInfoItemCount = {
                        order = 13,
                        name = L["Item Count"],
                        desc = L["How many recent items to list."],
                        type = "range",
                        width = 1,
                        min = 1,
                        max = 20,
                        step = 1,
                    },
                    moreInfoTimeframe = {
                        order = 14,
                        name = L["Timeframe Days"],
                        desc = L["How far back in time to look for the recent loot history."],
                        type = "range",
                        width = 1,
                        min = 1,
                        max = 365,
                        step = 1,
                        get = function(info)
                            return math.floor(Env.settings[info[#info]] / 86400) -- Convert to days.
                        end,
                        set = function(info, val)
                            ---@diagnostic disable-next-line: no-unknown
                            Env.settings[info[#info]] = val * 86400 -- Convert to seconds.
                            OptionChanged()
                        end,
                    },
                }
            },
            hostGroup = {
                order = 200,
                type = "group",
                name = L["Host Settings"],
                get = function(info)
                    return Env.settings.lootSession[info[#info]]
                end,
                set = function(info, val)
                    ---@diagnostic disable-next-line: no-unknown
                    Env.settings.lootSession[info[#info]] = val
                    OptionChanged()
                end,
                args = {
                    timeout = {
                        order = 1,
                        name = L["Roll Timeout"],
                        desc = L["How many seconds do players have for selecting a response."],
                        type = "range",
                        width = "full",
                        min = 10,
                        max = 300,
                        step = 1,
                    },
                    unveilWaitAllRolls = {
                        order = 2,
                        name = L["Unveil After Timeout"],
                        desc = L["Only unveil the next item if roll time is over."],
                        type = "toggle",
                        width = 1,
                    },
                    spacerResponses = MakeHackySpacer(9),
                    headerResponses = {
                        order = 10,
                        type = "header",
                        name = L["Responses"]
                    },
                    descCound = {
                        order = 11,
                        type = "description",
                        name = L["Configure the available responses if you are the host. A pass button is always shown."]
                    },
                    responseCount = {
                        order = 12,
                        name = L["Number of Buttons"],
                        desc = L["How many buttons to show as options."],
                        type = "range",
                        width = "full",
                        min = 0,
                        max = MAX_RESPONSE_BUTTONS,
                        step = 1,
                    },
                    slotWeights = CreateSlotWeightOptions(ORDER_LAST_RESPONSE_BUTTON + 1, OptionChanged),
                    itemOverrides = CreateItemOverrideOptions(ORDER_LAST_RESPONSE_BUTTON + 2, OptionChanged),
                }
            },
            pointDistributionGroup = {
                order = 300,
                type = "group",
                name = L["Point Distribution"],
                get = function(info)
                    return Env.settings.pointDistrib[info[#info]]
                end,
                set = function(info, val)
                    ---@diagnostic disable-next-line: no-unknown
                    Env.settings.pointDistrib[info[#info]] = val
                    OptionChanged()
                end,
                args = {
                    headerPrep = {
                        order = 1,
                        type = "header",
                        name = L["Preperation"]
                    },
                    baseReadyPoints = {
                        order = 2,
                        name = L["Base Points"],
                        desc = L["Points given for being in raid group when using the preperation distribution function."],
                        type = "range",
                        width = 2,
                        min = 0,
                        max = 100,
                        step = 1,
                    },
                    inRangeReadyPoints = {
                        order = 3,
                        name = L["In Range Points"],
                        desc = L["Points given for being in range when using the preperation distribution function."],
                        type = "range",
                        width = 1,
                        min = 0,
                        max = 100,
                        step = 1,
                    },
                    inRangeReadyMaxDistance = {
                        order = 4,
                        name = L["Max Distance"],
                        desc = L["Maximum distance to count as in range. Only works in open world. Same instance is always seen as in range."],
                        type = "range",
                        width = 1,
                        min = 40,
                        max = 1000,
                        step = 10,
                    },
                    worldBuffPoints = {
                        order = 10,
                        name = L["Points per Worldbuff"],
                        desc = L["The sum of worldbuff points is rounded to full numbers!"],
                        type = "range",
                        width = 1,
                        min = 0,
                        max = 10,
                        step = 0.1,
                        hidden = function() return not Env.IS_CLASSIC end,
                    },
                    worldBuffPointsMax = {
                        order = 11,
                        name = L["Max. Worldbuff Points"],
                        desc = L["Maximum points that can be acquired from worldbuffs."],
                        type = "range",
                        width = 1,
                        min = 1,
                        max = 100,
                        step = 1,
                        hidden = function() return not Env.IS_CLASSIC end,
                    },
                    worldBuffMinDuration = {
                        order = 12,
                        name = L["Worldbuff min. Duration"],
                        desc = L["Duration in seconds a buff needs to have to count."],
                        type = "range",
                        width = 2,
                        min = 0,
                        max = 3600,
                        step = 60,
                        hidden = function() return not Env.IS_CLASSIC end,
                    },
                    spacerDesc = {
                        order = 19,
                        type = "description",
                        name = "",
                        image = GetImagePath("icon_die_trans80.png"),
                        imageWidth = 0.01, -- Hacky spacer...
                        imageHeight = 20,
                    },
                    headerRaidCompletion = {
                        order = 20,
                        type = "header",
                        name = L["Raid Completion"]
                    },
                    raidCompleteDefaultPoints = {
                        order = 21,
                        name = L["Default Points"],
                        desc = L["The default point value that is prefilled in the distribution form."],
                        type = "range",
                        width = 2,
                        min = 0,
                        max = 100,
                        step = 1,
                    },
                }
            },
            deciderGroup = {
                order = 400,
                type = "group",
                name = L["Miscellaneous"],
                get = function(info)
                    return Env.settings.misc[info[#info]]
                end,
                set = function(info, val)
                    ---@diagnostic disable-next-line: no-unknown
                    Env.settings.misc[info[#info]] = val
                    OptionChanged()
                end,
                args = {
                    deciderAutoClose = {
                        order = 1,
                        name = L["Decider Wheel Close Timer"],
                        desc = L["0 = disable"],
                        type = "range",
                        width = 1,
                        min = 0,
                        max = 20,
                        step = 1,
                    },
                    deciderPlaySound = {
                        order = 2,
                        name = L["Decider Wheel Sound"],
                        type = "toggle",
                        width = 1,
                    }
                }
            },
            debugGroup = {
                order = -1,
                type = "group",
                name = "Debug",
                args = {
                    logLevel = {
                        order = 1,
                        type = "select",
                        name = L["Debug Log Level"],
                        values = {
                            [1] = L["Off"],
                            [2] = L["Debug"],
                            [3] = L["Verbose Data"],
                        }
                    },
                    testMode = {
                        order = 2,
                        type = "toggle",
                        name = L["Test mode"],
                        desc = L["Create test player entries when hosting a session."]
                    }
                }
            },
        }
    }

    local responseArgs = optionTable.args.hostGroup.args
    local perRow = 11

    for i = 1, MAX_RESPONSE_BUTTONS do
        if not Env.settings.lootSession.responseButtons[i] then
            Env.settings.lootSession.responseButtons[i] = {
                response = "Button" .. i,
                color = { 1, 1, 1 },
                costBaseFixed = 0,
                costBasePercent = 0,
                minPointsNeeded = 0,
                isNeedRoll = false,
                rollType = "roll",
                noCompCostBaseFixed = 0,
                noCompCostBasePercent = 0,
            }
        end

        responseArgs["up" .. i] = {
            order = ORDER_LAST_RESPONSE_BUTTON - i * perRow + 1,
            name = "",
            type = "execute",
            width = 0.1,
            image = "Interface\\Buttons\\UI-ScrollBar-ScrollUpButton-Up",
            disabled = function(info)
                return i == Env.settings.lootSession.responseCount
            end,
            func = function()
                local tempResponse = Env.settings.lootSession.responseButtons[i]
                Env.settings.lootSession.responseButtons[i] = Env.settings.lootSession.responseButtons[i + 1]
                Env.settings.lootSession.responseButtons[i + 1] = tempResponse
            end,
            hidden = function()
                return Env.settings.lootSession.responseCount < i
            end,
        }
        responseArgs["down" .. i] = {
            order = ORDER_LAST_RESPONSE_BUTTON - i * perRow + 2,
            name = "",
            type = "execute",
            width = 0.1,
            image = "Interface\\Buttons\\UI-ScrollBar-ScrollDownButton-Up",
            disabled = function()
                return i == 1
            end,
            func = function()
                local tempResponse = Env.settings.lootSession.responseButtons[i]
                Env.settings.lootSession.responseButtons[i] = Env.settings.lootSession.responseButtons[i - 1]
                Env.settings.lootSession.responseButtons[i - 1] = tempResponse
            end,
            hidden = function()
                return Env.settings.lootSession.responseCount < i
            end,
        }
        responseArgs["button" .. i] = {
            order = ORDER_LAST_RESPONSE_BUTTON - i * perRow + 3,
            name = L["Button %d"]:format(i),
            desc = L["Set the response for button %d."]:format(i),
            type = "input",
            width = 1,
            get = function() return Env.settings.lootSession.responseButtons[i].response end,
            set = function(info, value)
                if value == "" then return end
                Env.settings.lootSession.responseButtons[i].response = tostring(value)
            end,
            hidden = function() return Env.settings.lootSession.responseCount < i end,
        }
        responseArgs["color" .. i] = {
            order = ORDER_LAST_RESPONSE_BUTTON - i * perRow + 4,
            name = "", -- L["Color"],
            desc = L["Color used for response."],
            width = 0.15,
            type = "color",
            get = function() return unpack(Env.settings.lootSession.responseButtons[i].color) end,
            set = function(info, r, g, b, a) Env.settings.lootSession.responseButtons[i].color = { r, g, b } end,
            hidden = function() return Env.settings.lootSession.responseCount < i end,
        }
        responseArgs["minPoints" .. i] = {
            order = ORDER_LAST_RESPONSE_BUTTON - i * perRow + 5,
            type = "range",
            min = 0,
            max = 100,
            step = 1,
            name = L["Min. Points Needed"],
            desc = L["Minimum points needed to use this category."],
            width = 1.15,
            get = function() return Env.settings.lootSession.responseButtons[i].minPointsNeeded end,
            set = function(info, val)
                Env.settings.lootSession.responseButtons[i].minPointsNeeded = val
            end,
            hidden = function() return Env.settings.lootSession.responseCount < i end,
        }
        responseArgs["isNeed" .. i] = {
            order = ORDER_LAST_RESPONSE_BUTTON - i * perRow + 6,
            type = "toggle",
            name = L["Need Roll"],
            desc = L["Whether this response counts as a need roll for point deduction."],
            width = 1.25,
            get = function() return Env.settings.lootSession.responseButtons[i].isNeedRoll end,
            set = function(info, val)
                Env.settings.lootSession.responseButtons[i].isNeedRoll = val
            end,
            hidden = function() return Env.settings.lootSession.responseCount < i end,
        }
        responseArgs["rollType" .. i] = {
            order = ORDER_LAST_RESPONSE_BUTTON - i * perRow + 7,
            type = "select",
            values = function()
                ---@type table<RollType, string>
                local items = {
                    roll = "Roll",
                    points = "Points",
                    rollAndPoints = "Roll and Points",
                }
                return items
            end,
            name = L["Roll Type"],
            desc = L["Just use die, use points or both."],
            width = 1.25,
            get = function() return Env.settings.lootSession.responseButtons[i].rollType end,
            set = function(info, val)
                Env.settings.lootSession.responseButtons[i].rollType = val
            end,
            hidden = function() return Env.settings.lootSession.responseCount < i end,
        }
        responseArgs["baseCost" .. i] = {
            order = ORDER_LAST_RESPONSE_BUTTON - i * perRow + 8,
            type = "range",
            min = 0,
            max = 1000,
            step = 1,
            name = L["Base cost (flat)"],
            desc = L["Base point cost for this roll category."],
            width = 1.25,
            get = function() return Env.settings.lootSession.responseButtons[i].costBaseFixed end,
            set = function(info, val)
                Env.settings.lootSession.responseButtons[i].costBaseFixed = val
            end,
            hidden = function() return Env.settings.lootSession.responseCount < i end,
        }
        responseArgs["baseCostPct" .. i] = {
            order = ORDER_LAST_RESPONSE_BUTTON - i * perRow + 9,
            type = "range",
            min = 0,
            max = 1000,
            step = 1,
            name = L["Base cost (%)"],
            desc = L["Base percent point cost for this roll category."],
            width = 1.25,
            get = function() return Env.settings.lootSession.responseButtons[i].costBasePercent end,
            set = function(info, val)
                Env.settings.lootSession.responseButtons[i].costBasePercent = val
            end,
            hidden = function() return Env.settings.lootSession.responseCount < i end,
        }
        responseArgs["baseCostNoComp" .. i] = {
            order = ORDER_LAST_RESPONSE_BUTTON - i * perRow + 10,
            type = "range",
            min = 0,
            max = 1000,
            step = 1,
            name = L["No competition (flat)"],
            desc = L["Base point cost for this roll category when no other need roll exists."],
            width = 1.25,
            get = function() return Env.settings.lootSession.responseButtons[i].noCompCostBaseFixed end,
            set = function(info, val)
                Env.settings.lootSession.responseButtons[i].noCompCostBaseFixed = val
            end,
            hidden = function() return Env.settings.lootSession.responseCount < i end,
        }
        responseArgs["baseCostPctNoComp" .. i] = {
            order = ORDER_LAST_RESPONSE_BUTTON - i * perRow + 11,
            type = "range",
            min = 0,
            max = 1000,
            step = 1,
            name = L["No competition (%)"],
            desc = L["Base percent point cost for this roll category when no other need roll exists."],
            width = 1.25,
            get = function() return Env.settings.lootSession.responseButtons[i].noCompCostBasePercent end,
            set = function(info, val)
                Env.settings.lootSession.responseButtons[i].noCompCostBasePercent = val
            end,
            hidden = function() return Env.settings.lootSession.responseCount < i end,
        }
    end

    return optionTable
end

---@type integer|nil
local settingsCategoryId = nil

--- Setup SV tables, check settings and setup settings menu
Env:OnAddonLoaded(function()
    AceConfigRegistry:RegisterOptionsTable(addonName, CreateOptionTable())
    local _, id = AceConfigDialog:AddToBlizOptions(addonName, addonName)
    settingsCategoryId = id
end)

function Env.UI.ShowConfigWindow()
    if C_SettingsUtil and C_SettingsUtil.OpenSettingsPanel then
        C_SettingsUtil.OpenSettingsPanel(settingsCategoryId)
    else
        Settings.OpenToCategory(settingsCategoryId)
    end
end

Env:RegisterSlashCommand("config", L["Opens the config window."], Env.UI.ShowConfigWindow)
