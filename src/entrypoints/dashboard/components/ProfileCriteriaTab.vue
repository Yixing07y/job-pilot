<script setup lang="ts">
import { computed, onMounted, reactive, ref } from 'vue';
import { DEFAULT_PROFILE_ID } from '@/core/constants';
import { buildCriteriaFromDraft } from '@/core/defaults';
import {
  BOSS_COMPANY_SIZE_OPTIONS,
  BOSS_FINANCING_STAGE_OPTIONS,
  BOSS_INDUSTRY_OPTIONS,
  BOSS_SALARY_OPTIONS,
} from '@/boss/filter-options';
import type { ResumeAiResult, RiskFlag } from '@/core/types';
import { extractResumeText } from '@/services/resume-extract';
import { backgroundApi } from '@/ui/background-client';
import {
  ALL_RISK_FLAGS,
  RISK_FLAG_LABELS,
  abilityToForm,
  criteriaToForm,
  emptyAbilityForm,
  emptyCriteriaForm,
  formToAbility,
  formToCriteria,
  type AbilityForm,
  type CriteriaForm,
} from '@/ui/form-models';
import { getRepos } from '@/ui/repos';
import { resumeKindForFile } from '@/ui/resume-file';

const profileId = DEFAULT_PROFILE_ID;
const resumeText = ref('');
const resumeMessage = ref('');
const fileName = ref('');
const fileBlob = ref<Blob | null>(null);
const fileMime = ref('');
const resumeId = ref('');
const abilityForm = reactive<AbilityForm>(emptyAbilityForm());
const criteriaForm = reactive<CriteriaForm>(emptyCriteriaForm());
const industryKeyword = ref('');
const loading = ref(false);
const busy = ref(false);
const error = ref('');
const message = ref('');
const riskFlags: RiskFlag[] = ALL_RISK_FLAGS;

const filteredIndustries = computed(() => {
  const keyword = industryKeyword.value.trim().toLowerCase();
  if (!keyword) return BOSS_INDUSTRY_OPTIONS;
  return BOSS_INDUSTRY_OPTIONS.filter((option) => option.label.toLowerCase().includes(keyword));
});

function errorMessage(reason: unknown): string {
  return reason instanceof Error ? reason.message : String(reason);
}

function clearNativeFilters(): void {
  criteriaForm.companySizes = [];
  criteriaForm.financingStages = [];
  criteriaForm.industries = [];
  criteriaForm.salaryRange = '';
}

async function load(): Promise<void> {
  loading.value = true;
  try {
    const repos = await getRepos();
    const [ability, criteria, latestResume] = await Promise.all([
      repos.getCurrentAbilityProfile(profileId),
      repos.getCurrentCriteria(profileId),
      repos.getLatestResume(profileId),
    ]);
    if (ability) {
      Object.assign(abilityForm, abilityToForm(ability));
      resumeId.value = ability.resumeId;
    } else {
      Object.assign(abilityForm, emptyAbilityForm());
    }
    if (criteria) Object.assign(criteriaForm, criteriaToForm(criteria.data));
    else Object.assign(criteriaForm, emptyCriteriaForm());
    if (latestResume) {
      resumeText.value = latestResume.text;
      fileName.value = latestResume.fileName;
      fileMime.value = latestResume.mime;
      resumeId.value = latestResume.id;
      resumeMessage.value = `已加载最近简历：${latestResume.fileName}`;
    }
  } catch (reason) {
    error.value = errorMessage(reason);
  } finally {
    loading.value = false;
  }
}

async function onFileChange(event: Event): Promise<void> {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  if (!file) return;
  error.value = '';
  message.value = '';
  try {
    const kind = resumeKindForFile(file);
    const text = await extractResumeText({ kind, file });
    fileName.value = file.name;
    fileBlob.value = file;
    fileMime.value =
      file.type ||
      (kind === 'pdf'
        ? 'application/pdf'
        : 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
    resumeText.value = text;
    resumeMessage.value = `已从 ${file.name} 提取 ${text.length} 个字符，请点击“AI 解析生成初稿”`;
  } catch (reason) {
    error.value = errorMessage(reason);
  } finally {
    input.value = '';
  }
}

async function parseResume(): Promise<void> {
  error.value = '';
  message.value = '';
  if (!resumeText.value.trim()) {
    error.value = '请先上传 PDF/DOCX 简历或粘贴文本';
    return;
  }
  busy.value = true;
  try {
    const repos = await getRepos();
    const blob = fileBlob.value ?? new Blob([resumeText.value], { type: 'text/plain' });
    const saved = await repos.saveResume({
      profileId,
      fileName: fileName.value || '粘贴简历.txt',
      mime: fileMime.value || 'text/plain',
      blob,
      text: resumeText.value,
    });
    resumeId.value = saved.id;
    const result: ResumeAiResult = await backgroundApi.parseResume(resumeText.value);
    Object.assign(abilityForm, abilityToForm(result.abilityProfile));
    Object.assign(criteriaForm, criteriaToForm(buildCriteriaFromDraft(result.criteriaDraft)));
    message.value = 'AI 初稿已生成，请检查下方内容并点击“保存并确认”。';
    await repos.addLog({
      level: 'success',
      category: 'profile',
      message: 'AI 解析简历完成，已生成能力画像与条件初稿',
    });
  } catch (reason) {
    error.value = errorMessage(reason);
  } finally {
    busy.value = false;
  }
}

async function saveAll(): Promise<void> {
  error.value = '';
  message.value = '';
  if (!resumeId.value) {
    error.value = '请先上传简历并点击 AI 解析';
    return;
  }
  try {
    const abilityData = formToAbility(abilityForm);
    const criteriaData = formToCriteria(criteriaForm);
    if (criteriaData.directions.primary.length === 0) {
      throw new Error('至少填写一个主投方向');
    }
    if (criteriaData.searchKeywords.length === 0) {
      throw new Error('至少填写一个搜索关键词');
    }
    const repos = await getRepos();
    const settings = await backgroundApi.getSettings();
    await repos.saveAbilityProfile(
      profileId,
      resumeId.value,
      abilityData,
      settings.ai.model || 'manual',
    );
    await repos.saveCriteria(profileId, criteriaData, true);
    await repos.addLog({
      level: 'success',
      category: 'criteria',
      message: '档案与筛选条件已保存并确认',
    });
    message.value = '档案与筛选条件已保存并确认';
    await load();
  } catch (reason) {
    error.value = errorMessage(reason);
  }
}

onMounted(() => {
  void load();
});
</script>

<template>
  <div>
    <div class="page-header">
      <div>
        <h1 class="page-title">档案与条件</h1>
        <p class="page-subtitle">上传简历生成能力画像，并确认岗位筛选规则与 BOSS 原生搜索条件。</p>
      </div>
    </div>

    <p v-if="error" class="notice notice-error">{{ error }}</p>
    <p v-if="message" class="notice notice-success">{{ message }}</p>
    <p v-if="loading" class="loading-state">正在加载本地数据…</p>

    <section class="card">
      <div class="card-header">
        <div>
          <h2>简历与能力画像</h2>
          <p class="muted">支持 PDF / DOCX 上传，或直接粘贴简历文本。</p>
        </div>
      </div>

      <div class="grid-2">
        <div class="field">
          <span>上传 PDF / DOCX</span>
          <div class="upload-box">
            <input type="file" accept=".pdf,.docx" @change="onFileChange" />
          </div>
        </div>
        <div class="field">
          <span>当前简历</span>
          <div class="upload-box">
            <div class="strong">{{ fileName || '尚未选择文件' }}</div>
            <div class="muted">{{ resumeMessage || '上传或粘贴简历后点击 AI 解析' }}</div>
          </div>
        </div>
      </div>

      <label class="field">
        或直接粘贴 / 修改简历纯文本
        <textarea v-model="resumeText" rows="8" placeholder="在此粘贴简历文本"></textarea>
      </label>
      <div class="row row-wrap">
        <span class="muted">{{ resumeMessage }}（当前 {{ resumeText.length }} 字符）</span>
        <div class="actions mt-0">
          <button class="btn btn-primary" :disabled="busy || loading" @click="parseResume">
            {{ busy ? 'AI 解析中…' : 'AI 解析生成初稿' }}
          </button>
        </div>
      </div>

      <div class="divider"></div>
      <h3 class="section-title">能力画像（可编辑）</h3>
      <div class="grid-2">
        <label class="field">
          技能（每行一项）
          <textarea v-model="abilityForm.skills" rows="4"></textarea>
        </label>
        <label class="field">
          项目经历（每行一项）
          <textarea v-model="abilityForm.projects" rows="4"></textarea>
        </label>
        <label class="field">
          行业/领域（每行一项）
          <textarea v-model="abilityForm.domains" rows="3"></textarea>
        </label>
        <label class="field">
          优势要点（每行一项）
          <textarea v-model="abilityForm.strengths" rows="3"></textarea>
        </label>
        <label class="field">
          学历
          <input v-model="abilityForm.education" />
        </label>
        <label class="field">
          毕业年份
          <input v-model="abilityForm.graduationYear" />
        </label>
      </div>
    </section>

    <section class="card">
      <div class="card-header">
        <div>
          <h2>筛选条件</h2>
          <p class="muted">修改后需要点击“保存并确认”才会生效。</p>
        </div>
        <span class="pill pill-warn">保存后生效</span>
      </div>

      <div class="grid-2">
        <label class="field">
          主投方向（每行/逗号分隔）
          <textarea v-model="criteriaForm.primaryDirections" rows="3"></textarea>
        </label>
        <label class="field">
          可接受方向（每行/逗号分隔）
          <textarea v-model="criteriaForm.acceptableDirections" rows="3"></textarea>
        </label>
        <label class="field">
          排除方向（每行/逗号分隔）
          <textarea v-model="criteriaForm.excludedDirections" rows="3"></textarea>
        </label>
        <label class="field">
          搜索关键词（每行/逗号分隔）
          <textarea v-model="criteriaForm.searchKeywords" rows="3"></textarea>
        </label>
      </div>

      <h3 class="section-title">基础筛选</h3>
      <div class="grid-3">
        <label class="field">城市 / 地区<textarea v-model="criteriaForm.cities" rows="2"></textarea></label>
        <label class="field">求职类型（全职=含校招正式岗 / 实习 / 兼职）<textarea v-model="criteriaForm.jobTypes" rows="2"></textarea></label>
        <label class="field">排除词<textarea v-model="criteriaForm.excludeKeywords" rows="2"></textarea></label>
        <label class="field">期望届别<textarea v-model="criteriaForm.graduationYears" rows="2"></textarea></label>
        <label class="field">经验白名单<textarea v-model="criteriaForm.acceptedLabels" rows="2"></textarea></label>
        <label class="field">
          学历要求
          <select v-model="criteriaForm.educationLevel">
            <option value="不限">不限</option>
            <option value="大专">大专</option>
            <option value="本科">本科</option>
            <option value="硕士">硕士</option>
            <option value="博士">博士</option>
          </select>
        </label>
        <label class="field">薪资下限（K，可留空）<input v-model="criteriaForm.salaryMinK" /></label>
        <label class="field">HR 活跃天数门槛（默认 3 天；0=不限）<input v-model="criteriaForm.activeWithinDays" /></label>
        <label class="field">JD 最大允许年限（默认 1）<input v-model="criteriaForm.maxJdMinYears" /></label>
        <label class="field">匹配分阈值（0-100）<input v-model="criteriaForm.scoreThreshold" /></label>
        <label class="field">
          最低置信度
          <select v-model="criteriaForm.minConfidence">
            <option value="high">高</option>
            <option value="medium">中</option>
            <option value="low">低</option>
          </select>
        </label>
      </div>

      <div class="card card-soft" style="margin-bottom: 0">
        <div class="card-header">
          <div>
            <h3>BOSS 原生筛选</h3>
            <p class="muted">
              直接作为 BOSS 搜索条件生效；全部留空表示不限。城市沿用上方“城市 / 地区”。
            </p>
          </div>
          <button class="btn btn-ghost btn-small" @click="clearNativeFilters">清空原生筛选</button>
        </div>
        <div class="native-filter-grid">
          <div class="field">
            <span>公司规模（多选）</span>
            <div class="chip-scroll">
              <div class="chip-grid">
                <label v-for="option in BOSS_COMPANY_SIZE_OPTIONS" :key="option.code" class="chip">
                  <input v-model="criteriaForm.companySizes" type="checkbox" :value="option.label" />
                  {{ option.label }}
                </label>
              </div>
            </div>
          </div>
          <div class="field">
            <span>融资阶段（多选）</span>
            <div class="chip-scroll">
              <div class="chip-grid">
                <label v-for="option in BOSS_FINANCING_STAGE_OPTIONS" :key="option.code" class="chip">
                  <input v-model="criteriaForm.financingStages" type="checkbox" :value="option.label" />
                  {{ option.label }}
                </label>
              </div>
            </div>
          </div>
          <label class="field">
            薪资区间
            <select v-model="criteriaForm.salaryRange">
              <option value="">不限</option>
              <option v-for="option in BOSS_SALARY_OPTIONS" :key="option.code" :value="option.label">
                {{ option.label }}
              </option>
            </select>
          </label>
          <div class="field native-industry">
            <span>公司行业（多选）</span>
            <input
              v-model="industryKeyword"
              class="input-compact"
              placeholder="搜索行业，例如：互联网、人工智能"
            />
            <div class="chip-scroll">
              <div class="chip-grid">
                <label v-for="option in filteredIndustries" :key="option.code" class="chip">
                  <input v-model="criteriaForm.industries" type="checkbox" :value="option.label" />
                  {{ option.label }}
                </label>
              </div>
            </div>
          </div>
        </div>
      </div>

      <div class="field mt-12">
        <span>风险否决项</span>
        <div class="chip-grid">
          <label v-for="flag in riskFlags" :key="flag" class="chip">
            <input v-model="criteriaForm.vetoRiskFlags" type="checkbox" :value="flag" />
            {{ RISK_FLAG_LABELS[flag] }}
          </label>
        </div>
      </div>

      <div class="actions">
        <button class="btn btn-primary" :disabled="busy || loading" @click="saveAll">
          保存并确认
        </button>
      </div>
    </section>
  </div>
</template>
