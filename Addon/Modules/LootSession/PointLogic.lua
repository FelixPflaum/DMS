---@class AddonEnv
local Env = select(2, ...)

local L = Env:GetLocalization()

local PointLogic = {}
Env.PointLogic = PointLogic

---Check if roll should be counted as a points roll. Returns false and the response if it's not a point response to begin with.
---@param pointCount integer
---@param response LootResponse
---@param responseList LootResponse[]
---@return boolean doesCount True if roll can be treated as a point roll.
---@return LootResponse countsAs Response the roll should be treated as. Can be input resoponse if not point roll or valid points roll.
---@return string|nil reason Reason for why it doesn't count as a point roll.
function PointLogic.DoesRollCountAsPointRoll(pointCount, response, responseList)
    if not response.isPointsRoll then
        return false, response, nil
    end
    if pointCount < response.minPointsNeeded then
        -- Get the first response that's either not a point roll or where min points are satisfied.
        local replacementCandidate = responseList[response.id - 1]
        local _, replacement = PointLogic.DoesRollCountAsPointRoll(pointCount, replacementCandidate, responseList)
        return false, replacement, L["not enough shards"]
    end
    return true, response
end

---@param costWeights LootSessionInvTypeCostWeights
---@param itemOverrides LootSessionItemCostOverrides
---@param itemId integer
---@param classId integer
local function GetItemMultiplier(costWeights, itemOverrides, itemId, classId)
    local itemOverride = itemOverrides[itemId]
    if itemOverride then
        return itemOverride.costMult, true
    end

    local invType = C_Item.GetItemInventoryTypeByID(itemId)
    if invType == nil then
        local errMsg = ("InvType for item %d not available!")
        Env:PrintError(errMsg)
        error(errMsg)
    end

    if not costWeights[invType] then
        return 100, false
    end

    local slotWeight = costWeights[invType]
    local winnerClass = classId
    if slotWeight.classOverrides[winnerClass] then
        return slotWeight.classOverrides[winnerClass], false
    else
        return slotWeight.default, false
    end
end

---@class (exact) PointCostInfo
---@field effFlatCost integer
---@field effPctCost number
---@field flatCost integer
---@field pctCost integer
---@field multPct integer
---@field isItemOverride boolean

---@param response LootResponse
---@param costWeights LootSessionInvTypeCostWeights
---@param itemOverrides LootSessionItemCostOverrides
---@param itemId integer
---@param classId integer
---@return PointCostInfo
function PointLogic.GetItemCosts(response, costWeights, itemOverrides, itemId, classId)
    local multPct, isItemOverride = GetItemMultiplier(costWeights, itemOverrides, itemId, classId)
    local flatCost = response.baseCostFlat
    local pctCost = response.baseCostPct
    local mult = multPct / 100
    local effFlatCost = math.floor(flatCost * mult + 0.5)
    local effPctCost = math.floor(pctCost * mult + 0.5)
    return {
        effFlatCost = effFlatCost,
        effPctCost = effPctCost,
        flatCost = flatCost,
        pctCost = pctCost,
        multPct = multPct,
        isItemOverride = isItemOverride
    }
end

---@alias DeductReason
---| "contested" Other point or need rolls exist for the item.
---| "uncontested" This is the only need roll on the item
---| "notPointRoll" Is no point roll, nothing should be done.

---@class (exact) PointDeductData
---@field removePoints integer
---@field baseCostFlat integer
---@field baseCostPct integer
---@field costMultPct integer
---@field isItemOverride boolean

---Get how many points should be removed from the given winner.
---@param hostItem SessionHost_Item
---@param winnerItemResponse SessionHost_ItemResponse
---@param winnerCurrentPoints integer
---@param costWeights LootSessionInvTypeCostWeights
---@param itemOverrides LootSessionItemCostOverrides
---@return PointDeductData? pointsToDeduct Data about points to deduct, nil if not a point roll.
---@return DeductReason reason
function PointLogic.ShouldDeductPoints(hostItem, winnerItemResponse, winnerCurrentPoints, costWeights, itemOverrides)
    if not winnerItemResponse.response or not winnerItemResponse.response.isPointsRoll then
        return nil, "notPointRoll"
    end

    local costInfo = PointLogic.GetItemCosts(winnerItemResponse.response, costWeights, itemOverrides, hostItem.itemId, winnerItemResponse.candidate.classId)

    ---@type PointDeductData
    local dd = {
        removePoints = 0,
        baseCostFlat = costInfo.flatCost,
        baseCostPct = costInfo.pctCost,
        costMultPct = costInfo.multPct,
        isItemOverride = costInfo.isItemOverride,
    }

    -- Look for another point or need roll
    for candidateName, itemResponse in pairs(hostItem.responses) do
        if candidateName ~= winnerItemResponse.candidate.name then
            local ir = itemResponse.response
            -- Have other need or point roll.
            if ir and (ir.isNeedRoll or ir.isPointsRoll) then
                local removedPoints = costInfo.effFlatCost
                if winnerCurrentPoints > 0 then
                    removedPoints = removedPoints + winnerCurrentPoints * (costInfo.effPctCost / 100)
                end
                dd.removePoints = math.ceil(removedPoints)
                return dd, "contested"
            end
        end
    end

    return dd, "uncontested"
end
