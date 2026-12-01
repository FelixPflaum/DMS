---@class AddonEnv
local Env = select(2, ...)

local LibWindow = LibStub("LibWindow-1.1")

---@class DefaultPanelTemplate : Frame
---@field NineSlice any
---@field Bg Texture
---@field TitleContainer Frame

---@param self ButtonWindow
---@param text string
---@param onClick fun(button:ButtonWindowLeftButton)
local function AddLeftButton(self, text, onClick)
    if not self.LeftButton then
        ---@class ButtonWindowLeftButton : Button
        local button = CreateFrame("Button", nil, self, "UIPanelButtonTemplate")
        button:SetSize(80, 22)
        button:SetPoint("BOTTOMLEFT", 7, 6)
        button.RightSeparator = button:CreateTexture(nil, "BORDER");
        button.RightSeparator:SetTexture("Interface\\FrameGeneral\\UI-Frame");
        button.RightSeparator:SetTexCoord(0.90625000, 0.99218750, 0.00781250, 0.20312500);
        button.RightSeparator:SetWidth(11);
        button.RightSeparator:SetHeight(25);
        button.RightSeparator:SetPoint("TOPLEFT", button, "TOPRIGHT", -6, 1);
        self.LeftButton = button
    end

    self.LeftButton:SetText(text)
    self.LeftButton:SetScript("OnClick", onClick)
end

---@param self ButtonWindow
---@param text string
---@param onClick fun(button:ButtonWindowLeftButton)
local function AddRightButton(self, text, onClick)
    if not self.RightButton then
        ---@class ButtonWindowRightButton : Button
        local button = CreateFrame("Button", nil, self, "UIPanelButtonTemplate")
        button:SetSize(80, 22)
        button:SetPoint("BOTTOMRIGHT", -3, 6)
        button.LeftSeparator = button:CreateTexture(nil, "BORDER");
        button.LeftSeparator:SetTexture("Interface\\FrameGeneral\\UI-Frame");
        button.LeftSeparator:SetTexCoord(0.24218750, 0.32812500, 0.63281250, 0.82812500);
        button.LeftSeparator:SetWidth(11);
        button.LeftSeparator:SetHeight(25);
        button.LeftSeparator:SetPoint("TOPRIGHT", button, "TOPLEFT", 6, 1);
        self.RightButton = button
    end

    self.RightButton:SetText(text)
    self.RightButton:SetScript("OnClick", onClick)
end

---It works, ok?
---@param name string
---@param title string
---@param width integer
---@param height integer
---@param topInsetOffset integer
---@param hasButtonBar boolean
---@param libWinConfig table
---@param defaultPoint string|nil
---@param defaultX number|nil
---@param defaultY number|nil
---@return ButtonWindow
local function CreateButtonWindow(name, title, width, height, topInsetOffset, hasButtonBar, libWinConfig, defaultPoint, defaultX,
                                  defaultY)
    ---@class ButtonWindow : DefaultPanelTemplate
    ---@field SetTitle fun(self:ButtonWindow, title:string)
    ---@field onTopCloseClicked fun()|nil
    ---@field LeftButton ButtonWindowLeftButton|nil
    ---@field RightButton ButtonWindowRightButton|nil
    local frame = CreateFrame("Frame", name, UIParent, "DefaultPanelTemplate")
    frame:Hide()

    -- Fix those stupid borders.
    frame.NineSlice.RightEdge:SetPoint("TOPRIGHT", frame.NineSlice.TopRightCorner, "BOTTOMRIGHT", 1, 0)
    frame.Bg:SetPoint("TOPLEFT", 7, -21)
    frame.Bg:SetPoint("BOTTOMRIGHT", -3, 8)

    -- Content inset area.
    topInsetOffset = topInsetOffset + 23 or 60
    local bottomInsetOffset = hasButtonBar and 26 or 6
    frame.Inset = CreateFrame("Frame", nil, frame, "InsetFrameTemplate")
    frame.Inset:SetPoint("TOPLEFT", 7, -topInsetOffset)
    frame.Inset:SetPoint("BOTTOMRIGHT", -4, bottomInsetOffset)

    if Env.IS_FOREVER then
        local closeButton = CreateFrame("Button", nil, frame, "UIPanelCloseButton")
        closeButton:SetPoint("TOPRIGHT", frame, "TOPRIGHT", -3, 1)
        -- The native close button and the panel title use the same frame level on Forever.
        closeButton:SetFrameLevel(math.max(frame.TitleContainer:GetFrameLevel(), frame.NineSlice:GetFrameLevel()) + 1)
        if C_Texture.GetAtlasInfo("RedButton-Exit") then
            closeButton:SetNormalAtlas("RedButton-Exit")
        else
            local label = closeButton:CreateFontString(nil, "OVERLAY", "GameFontNormalLarge")
            label:SetPoint("CENTER")
            label:SetText("×")
        end
        frame.CloseButton = closeButton
    else
        frame.CloseButton = CreateFrame("Button", nil, frame, "UIPanelCloseButtonDefaultAnchors")
    end
    frame.CloseButton:SetScript("OnClick", function()
        if frame.onTopCloseClicked then
            return frame.onTopCloseClicked()
        end
        frame:Hide()
    end)

    -- Set default values.
    frame:SetTitle(title)
    frame:SetFrameStrata("DIALOG")
    frame:SetPoint(defaultPoint or "CENTER", defaultX or 0, defaultY or 0)
    frame:SetWidth(width)
    frame:SetHeight(height)
    frame:SetClampedToScreen(true)
    frame:EnableMouse(true)

    -- LibWindow scroll rescaling.
    LibWindow:Embed(frame)
    frame:RegisterConfig(libWinConfig) ---@diagnostic disable-line: undefined-field
    frame:SetScale(libWinConfig.scale or 1.0)
    frame:RestorePosition() ---@diagnostic disable-line: undefined-field
    frame:MakeDraggable() ---@diagnostic disable-line: undefined-field
    frame:SetScript("OnMouseWheel", function(f, d) if IsControlKeyDown() then LibWindow.OnMouseWheel(f, d) end end)

    -- Custom functions
    frame.AddLeftButton = AddLeftButton
    frame.AddRightButton = AddRightButton

    frame.Reset = function()
        libWinConfig.x = defaultX or 0
        libWinConfig.y = defaultY or 0
        libWinConfig.point = defaultPoint or "CENTER"
        frame:RestorePosition() ---@diagnostic disable-line: undefined-field
        libWinConfig.scale = 1.0
        frame:SetScale(1.0)
    end

    ---@param self ButtonWindow
    ---@param point FramePoint
    ---@param rel Frame
    ---@param relPoint FramePoint
    ---@param x number
    ---@param y number
    frame.SetPosition = function(self, point, rel, relPoint, x, y)
        local scale = self:GetScale()
        libWinConfig.x = x * scale
        libWinConfig.y = y * scale
        libWinConfig.point = point
        self:RestorePosition() ---@diagnostic disable-line: undefined-field
    end

    return frame
end

Env.UI = Env.UI or {}
Env.UI.CreateButtonWindow = CreateButtonWindow
