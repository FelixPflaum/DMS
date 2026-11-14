---@class AddonEnv
local Env = select(2, ...)

local L = Env:GetLocalization()
local LibDeflate = LibStub("LibDeflate")
local LibDialog = LibStub("LibDialog-1.1")

local EXPORT_KEY = "DMSPE"

---@class ProfessionData
---@field name string
---@field skillLineId integer
---@field skillLevel integer
---@field knownRecipeSpells integer[]

---Returns known recipes for the currently open profession.
---@return ProfessionData|nil
---@return string|nil warning
local function GetProfessionData()
    if not ProfessionsFrame or not ProfessionsFrame:IsShown()
        or not ProfessionsFrame.CraftingPage:IsShown() then
        return nil, L["Open a profession before running /dms profexport."]
    end
    if C_TradeSkillUI.IsDataSourceChanging() or not C_TradeSkillUI.IsTradeSkillReady() then
        return nil, L["Profession recipes are still loading. Please try again shortly."]
    end
    if not Professions.InLocalCraftingMode() then
        return nil, L["Open your own profession before running /dms profexport."]
    end

    -- Check filters that can hide learned recipes. The UI's default-filter check
    -- also requires showing unlearned recipes, which the export doesn't need.
    local search = C_TradeSkillUI.GetRecipeItemNameFilter()
    -- Numeric searches become item-level filters rather than name filters.
    local recipeList = ProfessionsFrame.CraftingPage.RecipeList
    if (search and search ~= "") or (recipeList and recipeList.SearchBox:GetText() ~= "") then
        return nil, L["Clear the profession search before running /dms profexport."]
    end
    if not C_TradeSkillUI.GetShowLearned() then
        return nil, L["Enable showing learned recipes before running /dms profexport."]
    end
    if C_TradeSkillUI.GetOnlyShowMakeableRecipes() then
        return nil, L["Disable the makeable recipes filter before running /dms profexport."]
    end
    if C_TradeSkillUI.GetOnlyShowSkillUpRecipes() then
        return nil, L["Disable the skill-up recipes filter before running /dms profexport."]
    end
    if C_TradeSkillUI.GetOnlyShowFirstCraftRecipes() then
        return nil, L["Disable the first-craft recipes filter before running /dms profexport."]
    end
    if C_TradeSkillUI.AreAnyInventorySlotsFiltered() then
        return nil, L["Clear the inventory slot filters before running /dms profexport."]
    end
    if C_TradeSkillUI.AnyRecipeCategoriesFiltered() then
        return nil, L["Clear the recipe category filters before running /dms profexport."]
    end
    if not Professions.AreAllSourcesUnfiltered() then
        return nil, L["Clear the recipe source filters before running /dms profexport."]
    end

    local professionInfo = C_TradeSkillUI.GetBaseProfessionInfo()
    local skillLineId = professionInfo and professionInfo.professionID
    if not skillLineId or skillLineId == 0 then
        return nil, L["Open a profession before running /dms profexport."]
    end

    local knownRecipeSpells = {} ---@type integer[]
    for _, recipeId in ipairs(C_TradeSkillUI.GetFilteredRecipeIDs()) do
        local recipeInfo = C_TradeSkillUI.GetRecipeInfo(recipeId)
        if not recipeInfo then
            return nil, L["Profession recipes are still loading. Please try again shortly."]
        end
        -- A list update can still contain recipes from the previous profession.
        if recipeInfo.learned and C_TradeSkillUI.IsRecipeInSkillLine(recipeId, skillLineId) then
            table.insert(knownRecipeSpells, recipeId)
        end
    end

    table.sort(knownRecipeSpells)
    return {
        name = professionInfo.professionName,
        skillLineId = skillLineId,
        skillLevel = professionInfo.skillLevel,
        knownRecipeSpells = knownRecipeSpells,
    }
end

local exportDialog = {
    text = L["Export Profession Recipes"],
    show_while_dead = true,
    -- Initialize after LibDialog has finished acquiring and resetting the edit box.
    on_show = function(self, encoded)
        local editbox = self.editboxes[1]
        editbox:SetText(encoded)
        editbox:SetCursorPosition(0)
        editbox:HighlightText()
    end,
    editboxes = {
        {
            on_enter_pressed = EditBox_ClearFocus,
            on_escape_pressed = EditBox_ClearFocus,
            auto_focus = false,
            label = L["Export Data"],
            width = 200,
        },
    },
    buttons = {
        { text = L["Ok"], on_click = function(self) LibDialog:Dismiss(self) end },
    },
}

Env:RegisterSlashCommand("profexport", L["Export known recipes for your currently open profession."], function()
    local profession, warning = GetProfessionData()
    if not profession then
        Env:PrintWarn(warning)
        return
    end

    local charName = Env.UnitNameForever("player");
    local serialized = charName .. ":" .. profession.skillLineId .. ":" .. profession.skillLevel .. ":" .. table.concat(profession.knownRecipeSpells, ",")

    local deflated = LibDeflate:CompressDeflate(serialized) ---@type string
    local encoded = EXPORT_KEY .. Env.Base64.encode(deflated)

    if LibDialog:ActiveDialog(exportDialog) then
        LibDialog:Dismiss(exportDialog)
    end
    exportDialog.text = L["%s (%d recipes)"]:format(profession.name, #profession.knownRecipeSpells)
    LibDialog:Spawn(exportDialog, encoded)
    Env:PrintSuccess(L["Exported %s with %d recipes. Copy export string to website to update your profession data."]:format(profession.name, #profession.knownRecipeSpells))
end)
