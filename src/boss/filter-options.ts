import { normalizeBossFilterLabel, normalizeExpLabel } from '@/core/normalize';

export interface BossFilterOption {
  label: string;
  code: string;
}

export const BOSS_SALARY_OPTIONS: readonly BossFilterOption[] = [
  { label: '3K以下', code: '402' },
  { label: '3-5K', code: '403' },
  { label: '5-10K', code: '404' },
  { label: '10-20K', code: '405' },
  { label: '20-50K', code: '406' },
  { label: '50K以上', code: '407' },
];

export const BOSS_COMPANY_SIZE_OPTIONS: readonly BossFilterOption[] = [
  { label: '0-20人', code: '301' },
  { label: '20-99人', code: '302' },
  { label: '100-499人', code: '303' },
  { label: '500-999人', code: '304' },
  { label: '1000-9999人', code: '305' },
  { label: '10000人以上', code: '306' },
];

export const BOSS_FINANCING_STAGE_OPTIONS: readonly BossFilterOption[] = [
  { label: '未融资', code: '801' },
  { label: '天使轮', code: '802' },
  { label: 'A轮', code: '803' },
  { label: 'B轮', code: '804' },
  { label: 'C轮', code: '805' },
  { label: 'D轮及以上', code: '806' },
  { label: '已上市', code: '807' },
  { label: '不需要融资', code: '808' },
];

export const BOSS_EXPERIENCE_OPTIONS: readonly BossFilterOption[] = [
  { label: '经验不限', code: '101' },
  { label: '应届', code: '102' },
  { label: '1年以内', code: '103' },
  { label: '1-3年', code: '104' },
  { label: '3-5年', code: '105' },
  { label: '5-10年', code: '106' },
  { label: '10年以上', code: '107' },
  { label: '在校', code: '108' },
];

export const BOSS_INDUSTRY_OPTIONS: readonly BossFilterOption[] = [
  { label: '电子商务', code: '100001' },
  { label: '游戏', code: '100002' },
  { label: '社交网络与媒体', code: '100003' },
  { label: '广告营销', code: '100004' },
  { label: '大数据', code: '100005' },
  { label: '医疗健康', code: '100006' },
  { label: '生活服务(O2O)', code: '100007' },
  { label: '在线教育', code: '100012' },
  { label: '企业服务', code: '100015' },
  { label: '新零售', code: '100017' },
  { label: '智能硬件', code: '100018' },
  { label: '互联网', code: '100020' },
  { label: '计算机软件', code: '100021' },
  { label: '计算机硬件', code: '100022' },
  { label: '计算机服务', code: '100023' },
  { label: '通信/网络设备', code: '100024' },
  { label: '运营商/增值服务', code: '100025' },
  { label: '电子/半导体/集成电路', code: '100026' },
  { label: '人工智能', code: '100028' },
  { label: '云计算', code: '100029' },
  { label: '物联网', code: '100030' },
  { label: '广告/公关/会展', code: '100101' },
  { label: '广播/影视', code: '100103' },
  { label: '文化艺术/娱乐', code: '100104' },
  { label: '银行', code: '100201' },
  { label: '保险', code: '100202' },
  { label: '互联网金融', code: '100206' },
  { label: '投资/融资', code: '100207' },
  { label: '租赁/拍卖/典当/担保', code: '100208' },
  { label: '财富管理', code: '100209' },
  { label: '其他金融业', code: '100210' },
  { label: '学前教育', code: '100301' },
  { label: '学校/学历教育', code: '100302' },
  { label: '培训/辅导机构', code: '100303' },
  { label: '学术/科研', code: '100304' },
  { label: '职业培训', code: '100305' },
  { label: '医疗服务', code: '100402' },
  { label: '医疗器械', code: '100403' },
  { label: '医美服务', code: '100404' },
  { label: '医药批发零售', code: '100406' },
  { label: '交通/运输', code: '100501' },
  { label: '批发/零售', code: '100503' },
  { label: '即时配送', code: '100505' },
  { label: '快递', code: '100506' },
  { label: '公路物流', code: '100507' },
  { label: '装卸搬运和仓储业', code: '100510' },
  { label: '客运服务', code: '100511' },
  { label: '咨询', code: '100601' },
  { label: '法律', code: '100602' },
  { label: '人力资源服务', code: '100604' },
  { label: '检测/认证', code: '100606' },
  { label: '其他专业服务', code: '100608' },
  { label: '房地产开发经营', code: '100701' },
  { label: '装修装饰', code: '100704' },
  { label: '建筑材料', code: '100705' },
  { label: '房地产中介/租赁', code: '100706' },
  { label: '土木工程', code: '100709' },
  { label: '汽车研发/制造', code: '100801' },
  { label: '汽车零部件', code: '100802' },
  { label: '4S店/后市场', code: '100803' },
  { label: '新能源汽车', code: '100804' },
  { label: '汽车经销商', code: '100806' },
  { label: '汽车后市场', code: '100807' },
  { label: '机械设备/机电/重工', code: '100901' },
  { label: '仪器仪表/工业自动化', code: '100902' },
  { label: '通用设备', code: '100906' },
  { label: '专用设备', code: '100907' },
  { label: '电气机械/器材', code: '100908' },
  { label: '金属制品', code: '100909' },
  { label: '化学原料/化学制品', code: '100912' },
  { label: '仪器仪表', code: '100913' },
  { label: '自动化设备', code: '100914' },
  { label: '新材料', code: '100916' },
  { label: '其他制造业', code: '100917' },
  { label: '食品/饮料/烟酒', code: '101001' },
  { label: '日化', code: '101002' },
  { label: '服装/纺织', code: '101003' },
  { label: '珠宝/首饰', code: '101006' },
  { label: '家具/家居', code: '101009' },
  { label: '家用电器', code: '101010' },
  { label: '进出口贸易', code: '101012' },
  { label: '餐饮', code: '101101' },
  { label: '酒店/民宿', code: '101102' },
  { label: '旅游/景区', code: '101103' },
  { label: '其他生活服务', code: '101106' },
  { label: '休闲/娱乐', code: '101107' },
  { label: '电力/热力/燃气/水利', code: '101205' },
  { label: '新能源', code: '101206' },
  { label: '光伏', code: '101208' },
  { label: '储能', code: '101209' },
  { label: '其他新能源', code: '101212' },
  { label: '政府/公共事业', code: '101301' },
  { label: '其他行业', code: '101304' },
  { label: '智能硬件/消费电子', code: '101401' },
  { label: '半导体/芯片', code: '101405' },
  { label: '电子/硬件开发', code: '101406' },
];

export function resolveBossFilterCodes(
  options: readonly BossFilterOption[],
  selected: readonly string[] | undefined,
): string[] {
  if (!selected || selected.length === 0) return [];
  const codeByLabel = new Map(options.map((option) => [option.label, option.code]));
  const codes: string[] = [];
  for (const label of selected) {
    const code = codeByLabel.get(label);
    if (code && !codes.includes(code)) codes.push(code);
  }
  return codes;
}

export function resolveExperienceCodes(selected: readonly string[] | undefined): string[] {
  if (!selected || selected.length === 0) return [];
  const codeByLabel = new Map(
    BOSS_EXPERIENCE_OPTIONS.map((option) => [normalizeExpLabel(option.label), option.code]),
  );
  const codes: string[] = [];
  for (const label of selected) {
    const code = codeByLabel.get(normalizeExpLabel(label));
    if (code && !codes.includes(code)) codes.push(code);
  }
  return codes;
}

export interface BossCompanyMeta {
  companySize?: string;
  financingStage?: string;
  industry?: string;
}

function companyMetaTokens(texts: readonly string[]): string[] {
  return texts
    .flatMap((text) => text.split(/[·|,，/、\s]+/))
    .map((token) => normalizeBossFilterLabel(token))
    .filter(Boolean);
}

function matchOptionLabel(
  options: readonly BossFilterOption[],
  tokens: readonly string[],
): string | undefined {
  for (const option of options) {
    if (tokens.includes(normalizeBossFilterLabel(option.label))) return option.label;
  }
  return undefined;
}

export function resolveCompanyMeta(texts: readonly string[]): BossCompanyMeta {
  const tokens = companyMetaTokens(texts);
  let companySize: string | undefined;
  for (const text of texts) {
    const normalized = normalizeBossFilterLabel(text);
    const match = normalized.match(/(?:少于)?\d+(?:-\d+)?人(?:以上)?/);
    if (match?.[0]) {
      companySize = match[0];
      break;
    }
  }
  return {
    companySize,
    financingStage: matchOptionLabel(BOSS_FINANCING_STAGE_OPTIONS, tokens),
    industry: matchOptionLabel(BOSS_INDUSTRY_OPTIONS, tokens),
  };
}

export function unsupportedBossFilterLabels(
  options: readonly { label: string }[],
  selected: readonly string[],
): string[] {
  const allowed = new Set(options.map((option) => option.label));
  return selected.filter((label) => !allowed.has(label));
}
