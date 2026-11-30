---@type table|nil
C_Engraving = {}

WOW_PROJECT_CAMELOT = 123

---@param unit string
---@param index integer
UnitBuff = function(unit, index) end

---@class ButtonFrameTemplate_TitleContainer : Frame
---@field TitleText FontString

---@class ButtonFrameTemplate_PortraitContainer : Frame
---@field portrait Texture

---@class ButtonFrameTemplate : Frame
---@field TitleContainer ButtonFrameTemplate_TitleContainer|nil
---@field TitleText FontString|nil
---@field PortraitContainer ButtonFrameTemplate_PortraitContainer|nil
---@field portrait Texture
---@field CloseButton Button
