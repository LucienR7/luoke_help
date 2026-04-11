<script setup>
import { computed, onMounted, ref } from "vue";
import { ElMessage } from "element-plus";
import "../styles/egg-query-app.css";
import {
    MATCH_META,
    getCreatureImageUrl,
    loadEggDataset,
    normalizePetId,
    searchEggCandidates,
    toNumber,
} from "../lib/egg-search";

const loadingData = ref(false);
const searching = ref(false);
const hasSearched = ref(false);

const diameterInput = ref("");
const weightInput = ref("");
const datasetRows = ref([]);
const resultItems = ref([]);
const brokenImages = ref(new Set());
const datasetSummary = ref({
    total: 0,
    totalPets: 0,
    exactCount: 0,
    rangeCount: 0,
});

const leadResult = computed(() => resultItems.value[0] ?? null);
const secondaryResults = computed(() => resultItems.value.slice(1, 9));
function formatNumber(value, digits = 3) {
    if (!Number.isFinite(value)) return "--";
    return Number(value.toFixed(digits)).toString();
}

function formatPercent(value, digits = 1) {
    if (!Number.isFinite(value)) return "--";
    return `${Number(value.toFixed(digits)).toString()}%`;
}

function hasCreatureImage(petId) {
    const normalized = normalizePetId(petId);
    return normalized && !brokenImages.value.has(normalized);
}

function handleImageError(petId) {
    const normalized = normalizePetId(petId);
    if (!normalized) return;
    const next = new Set(brokenImages.value);
    next.add(normalized);
    brokenImages.value = next;
}

function syncUrl() {
    if (typeof window === "undefined") return;

    const url = new URL(window.location.href);
    const diameter = String(diameterInput.value || "").trim();
    const weight = String(weightInput.value || "").trim();

    if (diameter) url.searchParams.set("d", diameter);
    else url.searchParams.delete("d");

    if (weight) url.searchParams.set("w", weight);
    else url.searchParams.delete("w");

    if (hasSearched.value && diameter && weight) url.searchParams.set("auto", "1");
    else url.searchParams.delete("auto");

    window.history.replaceState({}, "", url);
}

async function onSearch() {
    const diameter = toNumber(diameterInput.value);
    const weight = toNumber(weightInput.value);

    if (!Number.isFinite(diameter) || !Number.isFinite(weight)) {
        ElMessage.warning("请输入有效的蛋尺寸和蛋重量。");
        return;
    }

    if (diameter <= 0 || weight <= 0) {
        ElMessage.warning("蛋尺寸和蛋重量都必须大于 0。");
        return;
    }

    if (!datasetRows.value.length) {
        ElMessage.warning("当前还没有可查询的数据。");
        return;
    }

    searching.value = true;
    hasSearched.value = true;
    await new Promise((resolve) => setTimeout(resolve, 180));

    resultItems.value = searchEggCandidates(
        datasetRows.value,
        diameter,
        weight,
        formatPercent,
    );
    syncUrl();
    searching.value = false;
}

function onReset() {
    diameterInput.value = "";
    weightInput.value = "";
    hasSearched.value = false;
    resultItems.value = [];
    syncUrl();
}

function fillExample(diameter, weight) {
    diameterInput.value = diameter;
    weightInput.value = weight;
    onSearch();
}

function hydrateQueryFromUrl() {
    if (typeof window === "undefined") return;

    const params = new URLSearchParams(window.location.search);
    const diameter = (params.get("d") || "").trim();
    const weight = (params.get("w") || "").trim();
    if (!diameter || !weight) return;

    diameterInput.value = diameter;
    weightInput.value = weight;
    if (params.get("auto") === "1") onSearch();
}

onMounted(async () => {
    if (typeof document !== "undefined") {
        document.title = "洛克世界精灵蛋尺寸查询";
    }

    loadingData.value = true;
    try {
        const dataset = await loadEggDataset();
        datasetRows.value = dataset.rows;
        datasetSummary.value = dataset.summary;
    } catch (error) {
        console.error(error);
        ElMessage.error("数据加载失败，请稍后重试");
    } finally {
        loadingData.value = false;
    }

    hydrateQueryFromUrl();
});
</script>

<template>
    <div class="egg-app">
        <div class="egg-app__glow egg-app__glow--left" aria-hidden="true"></div>
        <div class="egg-app__glow egg-app__glow--right" aria-hidden="true"></div>

        <main class="egg-shell">
            <section class="search-hero rk-card">
                <div class="search-hero__copy">
                    <p class="eyebrow">洛克王国</p>
                    <h1>孵蛋一键查询</h1>
                    <p class="search-hero__lead">
                        填写蛋尺寸和蛋重量后，系统会给出候选精灵和孵化概率参考。
                    </p>
                </div>

                <el-form label-position="top" class="search-panel" @submit.prevent>
                    <div class="input-grid">
                        <el-form-item label="蛋尺寸（m）">
                            <el-input
                                :model-value="diameterInput"
                                type="number"
                                step="0.001"
                                size="large"
                                placeholder="例如 0.58"
                                clearable
                                @update:model-value="diameterInput = $event"
                                @keyup.enter="onSearch"
                            />
                        </el-form-item>

                        <el-form-item label="蛋重量（kg）">
                            <el-input
                                :model-value="weightInput"
                                type="number"
                                step="0.001"
                                size="large"
                                placeholder="例如 34.20"
                                clearable
                                @update:model-value="weightInput = $event"
                                @keyup.enter="onSearch"
                            />
                        </el-form-item>
                    </div>

                    <div class="query-actions">
                        <el-button size="large" class="ghost-btn" @click="onReset">重置</el-button>
                        <el-button size="large" type="primary" class="primary-btn" :loading="searching || loadingData" @click="onSearch">
                            开始查询
                        </el-button>
                    </div>
                </el-form>

                <div class="example-strip">
                    <span class="example-strip__label">快速试一组：</span>
                    <button type="button" class="example-chip" @click="fillExample('0.58', '34.20')">0.58 m / 34.20 kg</button>
                    <button type="button" class="example-chip" @click="fillExample('0.25', '5.26')">0.25 m / 5.26 kg</button>
                    <button type="button" class="example-chip" @click="fillExample('0.18', '1.36')">0.18 m / 1.36 kg</button>
                </div>

                <div class="helper-strip">
                    <span class="helper-chip">结果按孵化概率参考排序</span>
                    <span class="helper-chip">已收录 {{ datasetSummary.totalPets || "--" }} 只精灵</span>
                </div>
            </section>

            <section class="results-card rk-card">
                <div class="section-head">
                    <div>
                        <p class="eyebrow">查询结果</p>
                        <h2>候选精灵</h2>
                    </div>
                    <span v-if="leadResult" class="section-tip">
                        当前最高概率：{{ MATCH_META[leadResult.matchType]?.label || "候选" }}
                    </span>
                </div>

                <p v-if="leadResult" class="result-note">
                    以下为基于现有数据估算的孵化概率参考，不代表最终一定会孵出该精灵。
                </p>

                <el-skeleton :loading="loadingData || searching" animated :rows="6">
                    <template #default>
                        <div v-if="!hasSearched" class="empty-state">
                            <h3>输入尺寸和重量后查看结果</h3>
                            <p>最上方会显示概率最高的候选，下面是其他候选。</p>
                        </div>

                        <div v-else-if="!resultItems.length" class="empty-state">
                            <h3>没有匹配到候选</h3>
                            <p>可以换一组尺寸和重量再试试看。</p>
                        </div>

                        <div v-else class="results-layout">
                            <article class="lead-card">
                                <div class="lead-card__header">
                                    <div class="lead-card__avatar">
                                        <img
                                            v-if="hasCreatureImage(leadResult.petId)"
                                            :src="getCreatureImageUrl(leadResult.petId)"
                                            :alt="leadResult.pet"
                                            loading="lazy"
                                            @error="handleImageError(leadResult.petId)"
                                        />
                                        <span v-else>{{ leadResult.pet.slice(0, 1) }}</span>
                                    </div>

                                    <div class="lead-card__identity">
                                        <p class="lead-card__eyebrow">概率最高</p>
                                        <h3>{{ leadResult.pet }}</h3>
                                        <div class="lead-card__meta">
                                            <el-tag :type="MATCH_META[leadResult.matchType]?.tone || 'info'" round effect="light">
                                                {{ MATCH_META[leadResult.matchType]?.label || leadResult.matchType }}
                                            </el-tag>
                                            <span>#{{ normalizePetId(leadResult.petId) || "--" }}</span>
                                        </div>
                                    </div>

                                    <div class="lead-card__score">
                                        <strong>{{ formatPercent(leadResult.probability, 1) }}</strong>
                                        <span>孵化概率参考</span>
                                    </div>
                                </div>

                                <p class="lead-card__reason">{{ leadResult.reason }}</p>

                                <div class="lead-metrics">
                                    <article>
                                        <span>参考蛋尺寸</span>
                                        <strong>{{ leadResult.bestDiameter }}</strong>
                                    </article>
                                    <article>
                                        <span>参考蛋重量</span>
                                        <strong>{{ leadResult.bestWeight }}</strong>
                                    </article>
                                    <article>
                                        <span>分布贴合</span>
                                        <strong>{{ formatPercent(leadResult.distributionScore * 100) }}</strong>
                                    </article>
                                </div>
                            </article>

                            <div v-if="secondaryResults.length" class="result-group">
                                <h3 class="result-group__title">其他候选</h3>

                                <div class="candidate-grid">
                                <article v-for="item in secondaryResults" :key="`${item.petId}-${item.pet}`" class="candidate-card">
                                    <div class="candidate-card__head">
                                        <div class="candidate-card__avatar">
                                            <img
                                                v-if="hasCreatureImage(item.petId)"
                                                :src="getCreatureImageUrl(item.petId)"
                                                :alt="item.pet"
                                                loading="lazy"
                                                @error="handleImageError(item.petId)"
                                            />
                                            <span v-else>{{ item.pet.slice(0, 1) }}</span>
                                        </div>

                                        <div class="candidate-card__info">
                                            <h3>{{ item.pet }}</h3>
                                            <p>#{{ normalizePetId(item.petId) || "--" }}</p>
                                        </div>

                                        <el-tag :type="MATCH_META[item.matchType]?.tone || 'info'" round effect="light">
                                            {{ MATCH_META[item.matchType]?.label || item.matchType }}
                                        </el-tag>
                                    </div>

                                    <p class="candidate-card__reason">{{ item.reason }}</p>

                                    <div class="candidate-card__metrics">
                                        <span>尺寸 {{ item.bestDiameter }}</span>
                                        <span>重量 {{ item.bestWeight }}</span>
                                        <span>分布贴合 {{ formatPercent(item.distributionScore * 100) }}</span>
                                        <span>孵化概率参考 {{ formatPercent(item.probability, 1) }}</span>
                                    </div>

                                    <el-progress :percentage="item.probability" :stroke-width="8" :show-text="false" color="#0f766e" />
                                </article>
                                </div>
                            </div>
                        </div>
                    </template>
                </el-skeleton>
            </section>
        </main>
    </div>
</template>
