export const MATCH_META = {
    exact: {
        label: "精确记录",
        tone: "danger",
        summary: "输入值与现有精确记录完全一致。",
    },
    distribution: {
        label: "分布命中",
        tone: "warning",
        summary: "更贴近已知点位或已知分布密集区。",
    },
    range: {
        label: "范围命中",
        tone: "info",
        summary: "命中公开范围，但离分布中心稍远。",
    },
    nearest: {
        label: "最近候选",
        tone: "",
        summary: "未直接命中范围，按二维距离给出兜底候选。",
    },
};

export function toNumber(value) {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : NaN;
}

export function clamp(value, min, max) {
    return Math.min(max, Math.max(min, value));
}

function gaussian(z) {
    return Math.exp(-0.5 * z * z);
}

function adaptiveScale(value, min, max, ratio) {
    return clamp(value * ratio, min, max);
}

function nearlyEqual(a, b, epsilon = 1e-9) {
    return Math.abs(a - b) <= epsilon;
}

function normalizeRangeText(text) {
    return String(text ?? "")
        .trim()
        .replace(/\s+/g, "")
        .replace(/[—–－]/g, "-")
        .replace(/[～~]/g, "~");
}

function parseRange(raw) {
    const text = normalizeRangeText(raw);
    if (!text) return null;

    if (/^\d+(\.\d+)?$/.test(text)) {
        const value = Number(text);
        return Number.isFinite(value) ? { min: value, max: value } : null;
    }

    const parts = text.split(/[-~]/).filter(Boolean);
    if (parts.length !== 2) return null;

    const left = Number(parts[0]);
    const right = Number(parts[1]);
    if (!Number.isFinite(left) || !Number.isFinite(right)) return null;

    return left <= right ? { min: left, max: right } : { min: right, max: left };
}

function rangeSpan(range) {
    return Math.max(0, range.max - range.min);
}

function rangeCenter(range) {
    return (range.min + range.max) / 2;
}

function isPointRange(range) {
    return Math.abs(range.max - range.min) < 1e-12;
}

function inRange(value, range) {
    return value >= range.min && value <= range.max;
}

function distanceToRange(value, range) {
    if (value < range.min) return range.min - value;
    if (value > range.max) return value - range.max;
    return 0;
}

function scoreRow(diameter, weight, row) {
    const diameterInside = inRange(diameter, row.diameterRange);
    const weightInside = inRange(weight, row.weightRange);
    const diameterDiff = Math.abs(diameter - row.diameterCenter);
    const weightDiff = Math.abs(weight - row.weightCenter);

    let alignmentScore = 1;
    if (row.diameterSpan > 0 && row.weightSpan > 0) {
        const diameterProgress = clamp(
            (diameter - row.diameterRange.min) / row.diameterSpan,
            0,
            1,
        );
        const weightProgress = clamp(
            (weight - row.weightRange.min) / row.weightSpan,
            0,
            1,
        );
        alignmentScore = clamp(
            1 - Math.abs(diameterProgress - weightProgress),
            0.08,
            1,
        );
    }

    const exactDiameterScale = adaptiveScale(row.diameterCenter, 0.008, 0.018, 0.08);
    const exactWeightScale = adaptiveScale(row.weightCenter, 0.05, 0.16, 0.08);
    const densityDiameterScale =
        row.recordType === "exact"
            ? exactDiameterScale
            : Math.max(0.018, row.diameterSpan / 2.6);
    const densityWeightScale =
        row.recordType === "exact"
            ? exactWeightScale
            : Math.max(0.24, row.weightSpan / 2.4);
    const densityDiameterZ = diameterDiff / densityDiameterScale;
    const densityWeightZ = weightDiff / densityWeightScale;
    const distributionScore =
        Math.pow(gaussian(densityDiameterZ), 0.54) *
        Math.pow(gaussian(densityWeightZ), 0.46);

    const pointDiameterToleranceStrict = exactDiameterScale;
    const pointWeightToleranceStrict = exactWeightScale;
    const pointDiameterToleranceLoose = exactDiameterScale * 1.9;
    const pointWeightToleranceLoose = exactWeightScale * 1.9;

    if (
        row.recordType === "exact" &&
        nearlyEqual(diameter, row.diameterRange.min) &&
        nearlyEqual(weight, row.weightRange.min)
    ) {
        return {
            matchType: "exact",
            score: 1600 + distributionScore * 80,
            distributionScore,
            alignmentScore,
        };
    }

    if (
        row.recordType === "exact" &&
        diameterDiff <= pointDiameterToleranceStrict &&
        weightDiff <= pointWeightToleranceStrict
    ) {
        const distance = Math.sqrt(
            Math.pow(diameterDiff / pointDiameterToleranceStrict, 2) +
                Math.pow(weightDiff / pointWeightToleranceStrict, 2),
        );
        return {
            matchType: "distribution",
            score: 1480 - distance * 150 + distributionScore * 110,
            distributionScore,
            alignmentScore,
        };
    }

    if (
        row.recordType === "exact" &&
        diameterDiff <= pointDiameterToleranceLoose &&
        weightDiff <= pointWeightToleranceLoose
    ) {
        const distance = Math.sqrt(
            Math.pow(diameterDiff / pointDiameterToleranceLoose, 2) +
                Math.pow(weightDiff / pointWeightToleranceLoose, 2),
        );
        return {
            matchType: "distribution",
            score: 1180 - distance * 140 + distributionScore * 100,
            distributionScore,
            alignmentScore,
        };
    }

    if (diameterInside && weightInside) {
        const diameterHalf = Math.max(0.01, row.diameterSpan / 2);
        const weightHalf = Math.max(0.2, row.weightSpan / 2);
        const diameterZ = diameterDiff / (diameterHalf + 0.018);
        const weightZ = weightDiff / (weightHalf + 0.35);
        const centerScore =
            Math.pow(gaussian(diameterZ), 0.52) *
            Math.pow(gaussian(weightZ), 0.48);
        const densityBlend =
            row.recordType === "range"
                ? distributionScore * 0.7 + alignmentScore * 0.3
                : distributionScore;

        return {
            matchType: densityBlend >= 0.72 ? "distribution" : "range",
            score: centerScore * (0.72 + densityBlend * 0.28),
            distributionScore,
            alignmentScore,
        };
    }

    const edgeDistance = Math.sqrt(
        Math.pow(distanceToRange(diameter, row.diameterRange) / 0.05, 2) +
            Math.pow(distanceToRange(weight, row.weightRange) / 0.9, 2),
    );
    const distanceScore = 1 / (1 + edgeDistance);

    return {
        matchType: "nearest",
        score: distanceScore * (0.74 + distributionScore * 0.26),
        distributionScore,
        alignmentScore,
    };
}

function matchPriority(matchType) {
    const order = {
        exact: 0,
        distribution: 1,
        range: 2,
        nearest: 3,
    };
    return order[matchType] ?? 9;
}

function normalizeProbabilities(items) {
    const sum = items.reduce((total, item) => total + item._score, 0);
    if (sum <= 0) {
        return items.map((item) => ({
            ...item,
            probability: 0,
        }));
    }

    return items.map((item) => ({
        ...item,
        probability: Number(((item._score / sum) * 100).toFixed(2)),
    }));
}

function buildReason(item, formatPercent) {
    const distributionText = formatPercent(item.distributionScore * 100);

    if (item.matchType === "exact") {
        return "尺寸与重量与数据库中的精确点位完全重合。";
    }

    if (item.matchType === "distribution") {
        return `非常贴近已知点位分布，当前贴合度约 ${distributionText}。`;
    }

    if (item.matchType === "range") {
        return `命中公开范围，且落在已知分布附近，当前贴合度约 ${distributionText}。`;
    }

    return `未直接命中范围，按二维分布距离给出最近候选，当前贴合度约 ${distributionText}。`;
}

function aggregateByPet(scoredRows, formatPercent) {
    const grouped = new Map();

    for (const row of scoredRows) {
        if (!grouped.has(row.pet)) grouped.set(row.pet, []);
        grouped.get(row.pet).push(row);
    }

    const merged = [];

    for (const [pet, list] of grouped.entries()) {
        const sorted = [...list].sort((left, right) => {
            const byPriority = matchPriority(left.matchType) - matchPriority(right.matchType);
            if (byPriority !== 0) return byPriority;
            return right._score - left._score;
        });

        const best = sorted[0];
        let combinedScore = best._score;
        const supportWeights = [0.015, 0.005, 0.002];
        sorted.slice(1, 4).forEach((item, index) => {
            combinedScore += item._score * supportWeights[index];
        });
        merged.push({
            pet,
            petId: best.petId,
            matchType: best.matchType,
            bestDiameter: best.eggDiameter,
            bestWeight: best.eggWeight,
            recordType: best.recordType,
            matchCount: list.length,
            distributionScore: best.distributionScore,
            alignmentScore: best.alignmentScore,
            reason: buildReason(best, formatPercent),
            _score: combinedScore,
        });
    }

    return normalizeProbabilities(
        merged.sort((left, right) => {
            const byPriority = matchPriority(left.matchType) - matchPriority(right.matchType);
            if (byPriority !== 0) return byPriority;
            return right._score - left._score;
        }),
    );
}

export function normalizePetId(petId) {
    const raw = String(petId ?? "").trim();
    if (!raw || raw === "--") return "";
    const numeric = Number(raw);
    if (!Number.isFinite(numeric) || numeric <= 0) return "";
    return String(Math.trunc(numeric)).padStart(3, "0");
}

export function getCreatureImageUrl(petId) {
    const normalized = normalizePetId(petId);
    if (!normalized) return "";
    return `${import.meta.env.BASE_URL || "/"}creature-id-images/${normalized}.png`;
}

export async function loadEggDataset() {
    const baseUrl = import.meta.env.BASE_URL || "/";
    const datasetCandidates = [
        `${baseUrl}data/egg-measurements-next.json`,
        `${baseUrl}data/egg-measurements-final.json`,
    ];

    let response = null;
    let lastStatus = 0;
    for (const url of datasetCandidates) {
        response = await fetch(url, { cache: "no-store" });
        if (response.ok) break;
        lastStatus = response.status;
    }
    if (!response || !response.ok) {
        throw new Error(`dataset HTTP ${lastStatus || "unknown"}`);
    }

    const payload = await response.json();
    const groups = Array.isArray(payload?.groups) ? payload.groups : [];

    let exactCount = 0;
    let rangeCount = 0;

    const rows = groups.flatMap((group) => {
        const pet = group?.pet;
        if (!pet) return [];

        const petId = group?.petId ?? "--";
        const nextRows = [];
        const exactItems = Array.isArray(group?.exactItems) ? group.exactItems : [];
        const rangeItems = Array.isArray(group?.rangeItems) ? group.rangeItems : [];

        for (const item of exactItems) {
            const diameterRange = parseRange(item?.eggDiameter);
            const weightRange = parseRange(item?.eggWeight);
            if (!diameterRange || !weightRange) continue;

            exactCount += 1;
            nextRows.push({
                id: item.id,
                pet,
                petId,
                eggDiameter: item.eggDiameter,
                eggWeight: item.eggWeight,
                recordType: "exact",
                diameterRange,
                weightRange,
                diameterCenter: rangeCenter(diameterRange),
                weightCenter: rangeCenter(weightRange),
                diameterSpan: rangeSpan(diameterRange),
                weightSpan: rangeSpan(weightRange),
            });
        }

        for (const item of rangeItems) {
            const diameterRange = parseRange(item?.eggDiameter);
            const weightRange = parseRange(item?.eggWeight);
            if (!diameterRange || !weightRange) continue;

            rangeCount += 1;
            nextRows.push({
                id: item.id,
                pet,
                petId,
                eggDiameter: item.eggDiameter,
                eggWeight: item.eggWeight,
                recordType:
                    isPointRange(diameterRange) && isPointRange(weightRange)
                        ? "exact"
                        : "range",
                diameterRange,
                weightRange,
                diameterCenter: rangeCenter(diameterRange),
                weightCenter: rangeCenter(weightRange),
                diameterSpan: rangeSpan(diameterRange),
                weightSpan: rangeSpan(weightRange),
            });
        }

        return nextRows;
    });

    return {
        rows,
        summary: {
            total: payload?.total ?? rows.length,
            totalPets: payload?.totalPets ?? groups.length,
            exactCount,
            rangeCount,
        },
    };
}

export function searchEggCandidates(rows, diameter, weight, formatPercent) {
    const scoredRows = rows.map((row) => {
        const scored = scoreRow(diameter, weight, row);
        return {
            ...row,
            ...scored,
            _score: scored.score,
        };
    });

    return aggregateByPet(scoredRows, formatPercent).slice(0, 9);
}
