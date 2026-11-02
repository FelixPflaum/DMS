---@class AddonEnv
local Env = select(2, ...)

local EventEmitter = {}
EventEmitter.__index = EventEmitter

---Regsiter a callback for the event.
function EventEmitter:RegisterCallback(callback)
    table.insert(self._callbacks, callback)
end

---Trigger registered callbacks.
function EventEmitter:Trigger(...)
    ---@diagnostic disable-next-line: no-unknown
    for _, callback in ipairs(self._callbacks) do
        callback(...)
    end
end

--[[
Create an EventEmitter that provides callback registration and trigger functions.

Luals type support for payload data can be added like this:

```Lua
---@class TypeEventEmitter
---@field RegisterCallback fun(self:TypeEventEmitter, cb:fun(arg:any))
---@field Trigger fun(self:TypeEventEmitter, arg:any)
local emitter = Env:NewEventEmitter()
```
]]
function Env:NewEventEmitter()
    return setmetatable({ _callbacks = {} }, EventEmitter)
end
