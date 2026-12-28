<script setup lang="ts">
import { ref } from 'vue';
import HistoryTab from './components/HistoryTab.vue';
import LogsTab from './components/LogsTab.vue';
import ProfileCriteriaTab from './components/ProfileCriteriaTab.vue';
import QueueTab from './components/QueueTab.vue';
import SettingsTab from './components/SettingsTab.vue';

type TabKey = 'profile' | 'queue' | 'history' | 'logs' | 'settings';

const tabs: Array<{ key: TabKey; label: string; hint: string }> = [
  { key: 'profile', label: '档案与条件', hint: '简历、筛选条件' },
  { key: 'queue', label: '队列与投递', hint: '待投、已投与跟进' },
  { key: 'history', label: '运行历史', hint: '任务与投递记录' },
  { key: 'logs', label: '操作日志', hint: '操作与运行日志' },
  { key: 'settings', label: '设置', hint: 'AI、限额与数据' },
];

function initialTab(): TabKey {
  const params = new URLSearchParams(window.location.search);
  const hash = window.location.hash.replace(/^#/, '');
  const candidate = params.get('tab') ?? hash;
  return tabs.some((item) => item.key === candidate) ? (candidate as TabKey) : 'profile';
}

const tab = ref<TabKey>(initialTab());

function selectTab(key: TabKey): void {
  tab.value = key;
  window.history.replaceState(null, '', `#${key}`);
}
</script>

<template>
  <div class="app-shell">
    <aside class="sidebar">
      <div class="brand">
        <span class="brand-mark">求</span>
        <span>
          <span class="brand-title">JobPilot 求职助手</span>
          <span class="brand-sub" style="display: block">BOSS 直聘智能筛选与投递</span>
        </span>
      </div>

      <nav class="nav" aria-label="主导航">
        <button
          v-for="item in tabs"
          :key="item.key"
          :class="['nav-item', { active: tab === item.key }]"
          @click="selectTab(item.key)"
        >
          <span class="nav-dot"></span>
          <span>
            <span class="nav-item-main">{{ item.label }}</span>
            <span class="nav-item-sub">{{ item.hint }}</span>
          </span>
        </button>
      </nav>

      <div class="sidebar-footer">
        数据仅保存在当前浏览器本地。<br />
        自动打招呼仅点击“立即沟通”，不会发送附件或主动聊天。
      </div>
    </aside>

    <main class="main">
      <div class="content">
        <ProfileCriteriaTab v-if="tab === 'profile'" />
        <QueueTab v-else-if="tab === 'queue'" />
        <HistoryTab v-else-if="tab === 'history'" />
        <LogsTab v-else-if="tab === 'logs'" />
        <SettingsTab v-else />
      </div>
    </main>
  </div>
</template>
