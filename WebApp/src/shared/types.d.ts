import type { ConfigDataDynamic } from "@/server/configDynamic";
import type { ClassId } from "./wow";

type ApiUserEntry = {
    loginId: string;
    userName: string;
    permissions: number;
    lastActivity: number;
};

type ApiAuditEntry = {
    id: number;
    timestamp: number;
    loginId: string;
    userName: string;
    event: string;
    info: string;
};

type ApiPlayerEntry = {
    playerName: string;
    classId: ClassId;
    points: number;
    account?: string;
};

type ApiPointHistoryEntry = {
    guid: string;
    timestamp: number;
    playerName: string;
    pointChange: number;
    newPoints: number;
    changeType: PointChangeType;
    reason?: string;
};

type ApiLootHistoryEntry = {
    guid: string;
    timestamp: number;
    playerName: string;
    itemId: number;
    response: string;
};

type ApiItemEntry = {
    itemId: number;
    itemName: string;
    qualityId: number;
    iconName: string;
    iconId: number;
};

type ApiResponse = {
    error?: string;
};

type ApiAuthRes = ApiResponse & {
    loginId: string;
    loginToken: string;
};

type ApiAuthUserRes = ApiResponse & {
    invalidLogin: boolean;
    user: ApiUserEntry;
    itemDbVer: number;
};

type PagedRes<T> = ApiResponse & {
    pageOffset: number;
    haveMore: boolean;
    entries: T[];
};

type ApiAuditPageRes = PagedRes<ApiAuditEntry>;

type ApiUserRes = ApiResponse & {
    user: ApiUserEntry;
};

type ApiUserListRes = ApiResponse & {
    list: ApiUserEntry[];
};

type PointChangeType = "ITEM_AWARD" | "ITEM_AWARD_REVERTED" | "CUSTOM" | "RAID_READY" | "RAID_COMPLETE" | "DECAY";

type ApiPointChangeRequest = {
    playerName: string;
    reason: string;
    change: number;
};

type ApiPointChangeResult = ApiResponse & {
    playerName: string;
    change: number;
    newPoints: number;
};

type ApiMultiPointChangeRequest = {
    playerNames: string[];
    reason: string;
    change: number;
};

type ApiMultiPointChangeResult = ApiResponse & {
    change: number;
    updates: {
        playerName: string;
        newPoints: number;
    }[];
};

type ApiPointHistoryPageRes = PagedRes<ApiPointHistoryEntry>;

type ApiPointHistorySearchInput = {
    playerName?: string;
    searchName?: string;
    timeStart?: number;
    timeEnd?: number;
};

type ApiPointHistorySearchRes = ApiResponse & {
    list: ApiPointHistoryEntry[];
};

type ApiProfileResult = ApiResponse & {
    player: ApiPlayerEntry;
    pointHistory: ApiPointHistoryEntry[];
    lootHistory: ApiLootHistoryEntry[];
};

type ApiLootHistoryPageRes = PagedRes<ApiLootHistoryEntry>;

type LootHistorySearchInput = {
    playerName?: string;
    searchName?: string;
    timeStart?: number;
    timeEnd?: number;
    response?: string;
};

type ApiLootHistorySearchRes = ApiResponse & {
    results: ApiLootHistoryEntry[];
};

type AddonPointHistoryEntry = {
    guid: string;
    timeStamp: number; // Unix timestamp
    playerName: string;
    change: number;
    newPoints: number;
    type: PointChangeType;
    reason?: string; // Misc data for type.
};

type AddonPlayerEntry = {
    playerName: string;
    classId: number;
    points: number;
};

type AddonLootHistoryEntry = {
    guid: string; // Unique identifier for this loot distribution.
    timeStamp: number; // Unix timestamp of the award time.
    playerName: string; // The player the item was awarded to.
    itemId: number;
    response: string; // The response / award reason in the format {id,rgb_hexcolor}displayString
};

type AddonRollType = "roll" | "points" | "rollAndPoints";

type AddonRollCategory = {
    name: string;
    color: string;
    ordernum: number;
    costBaseFixed: number;
    costBasePercent: number;
    minPointsNeeded: number;
    isNeedRoll: boolean;
    rollType: AddonRollType;
    noCompCostBaseFixed: number;
    noCompCostBasePercent: number;
};

type AddonCostWeight = {
    slot: number;
    default: number;
    classOverrides: { classId: number; mult: number }[];
};

type AddonItemOverride = {
    itemId: number;
    disabledCats: string[];
    weightMult: number;
};

type AddonSettings = {
    startPoints: number;
    endPoints: number;
    rollCats: AddonRollCategory[];
    slotWeights: AddonCostWeight[];
    itemOverrides: AddonItemOverride[];
};

type AddonExport = {
    time: number;
    minTimestamp: number;
    players: AddonPlayerEntry[];
    pointHistory: AddonPointHistoryEntry[];
    lootHistory: AddonLootHistoryEntry[];
    settings?: AddonSettings;
};

type ApiAddonSettingRes = ApiResponse & {
    settings: AddonSettings;
};

type ApiSetAddonSettingReq = {
    settings: AddonSettings;
};

type ImportLog = {
    players: {
        new: AddonPlayerEntry;
        old?: ApiPlayerEntry;
    }[];
    lootHistory: {
        // make obj so it's easy to change later if needed
        new: AddonLootHistoryEntry;
    }[];
    pointHistory: {
        // make obj so it's easy to change later if needed
        new: AddonPointHistoryEntry;
    }[];
};

type ApiImportResult = ApiResponse & {
    log: ImportLog;
};

type ApiImportLogEntry = {
    id: number;
    timestamp: number;
    user: string;
    logData: string;
    userName: string;
};

type ApiImportLogListResult = ApiResponse & {
    logs: ApiImportLogEntry[];
};

type ApiImportLogRes = ApiResponse & {
    entry: ApiImportLogEntry;
};

type ApiExportResult = ApiResponse & {
    export: string;
};

type ApiDynSettings = ConfigDataDynamic;

type ApiSettingRes = ApiResponse & {
    settings: ApiDynSettings;
};

type ApiSetSettingReq = {
    changes: { key: string; value: unknown }[];
};

type ApiBackupListRes = ApiResponse & {
    list: string[];
};

type ApiMakeBackupRes = ApiResponse & { file: string };

type ApiItemDbStatusRes = ApiResponse & {
    version: string | null;
    updated: number | null;
    state: "idle" | "running" | "failed";
};

type ApiItemDbUpdateRes = ApiResponse & { alreadyRunning: boolean };

type ApiItemListRes = ApiResponse & {
    list: ApiItemEntry[];
    version: number;
};

type ApiPlayerRes = ApiResponse & {
    player: ApiPlayerEntry;
};

type ApiPlayerListRes = ApiResponse & {
    list: ApiPlayerEntry[];
};

type ApiSelfPlayerRes = ApiResponse & {
    myChars: ApiPlayerEntry[];
};

type AddonProfessionExport = {
    characterName: string;
    skillLineId: number;
    skillLevel: number;
    recipeSpellIds: number[];
};

type ApiProfessionUpdateReq = {
    input: string;
};

type ApiProfessionDeleteReq = {
    characterName: string;
    skillLineId: number;
};

type ApiProfessionUpdateRes = ApiResponse & {
    professionId: number;
    characterName: string;
    skillLineId: number;
    skillLevel: number;
    recipeCount: number;
};

type ApiProfessionListEntry = {
    skillLineId: number;
    skillLineName: string;
    characters: ApiProfessionCharacter[];
    knownRecipeCount: number;
    totalRecipeCount: number;
};

type ApiProfessionListRes = ApiResponse & {
    list: ApiProfessionListEntry[];
};

type ApiProfessionCharacter = {
    userId: string;
    characterName: string;
    skillLevel: number;
};

type ApiProfessionRecipeEntry = {
    recipeSpellId: number;
    iconName: string;
    names: Record<string, string>;
    characters: ApiProfessionCharacter[];
};

type ApiProfessionEntry = {
    skillLineId: number;
    skillLineName: string;
    characters: ApiProfessionCharacter[];
    defaultLocale: string;
    recipes: ApiProfessionRecipeEntry[];
};

type ApiProfessionRes = ApiResponse & {
    profession: ApiProfessionEntry;
};
