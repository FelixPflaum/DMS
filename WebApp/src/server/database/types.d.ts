import type { ClassId } from "@/client/typings/wow";
import type { PointChangeType } from "@/shared/types";

type UserRow = {
    loginId: string;
    loginToken: string;
    userName: string;
    validUntil: number;
    permissions: number;
    lastActivity: number;
};

type UserProfessionRow = {
    id: number;
    user_id: string;
    character_name: string;
    skill_line_id: number;
    skill_level: number;
};

type UserProfessionRecipeRow = {
    user_profession_id: number;
    recipe_spell_id: number;
};

type ProfessionDataRow = {
    skill_line_id: number;
    skill_line_name: string;
};

type ProfessionRecipeDataRow = {
    skill_line_id: number;
    recipe_spell_id: number;
    recipe_spell_icon_name: string;
};

type ProfessionRecipeNameRow = {
    recipe_spell_id: number;
    recipe_spell_name: string;
    locale_name: string;
};

type AuditRow = {
    id: number;
    timestamp: number;
    loginId: string;
    userName: string;
    event: string;
    info: string;
};

type SettingsRow = {
    skey: string;
    svalue: string;
};

type ItemDataRow = {
    itemId: number;
    itemName: string;
    qualityId: number;
    iconName: string;
    iconId: number;
};

type PlayerRow = {
    playerName: string;
    classId: ClassId;
    points: number;
    account?: string;
};

type PointHistoryRow = {
    guid: string;
    timestamp: number;
    playerName: string;
    pointChange: number;
    newPoints: number;
    changeType: PointChangeType;
    reason?: string;
};

type LootHistoryRow = {
    guid: string;
    timestamp: number;
    playerName: string;
    itemId: number;
    response: string;
};

type ImportLogsRow = {
    id: number;
    timestamp: number;
    user: string;
    logData: string;
};

type AddonRollCatRow = {
    ordernum: number;
    name: string;
    color: string;
    cost_fixed: number;
    cost_percent: number;
    min_points_needed: number;
    need_roll: number;
    roll_type: string;
    nocomp_cost_fixed: number;
    nocomp_cost_percent: number;
};

type AddonRollWeightsRow = {
    slot_id: number;
    multiplier: number;
    is_class_override: number;
};

type AddonRollWeightsRow = {
    slot_id: number;
    multiplier: number;
    is_class_override: number;
};

type AddonItemOverrideRow = {
    item_id: number;
    disable_cats: string;
    multiplier: number;
};
