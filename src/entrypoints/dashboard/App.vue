<script setup lang="ts">
import { ref } from 'vue';
import ProfileCriteriaTab from './components/ProfileCriteriaTab.vue';

type TabKey = 'profile' | 'queue' | 'history' | 'settings';

const tab = ref<TabKey>('profile');
const tabs: Array<{ key: TabKey; label: string }> = [
  { key: 'profile', label: '档案与条件' },
  { key: 'queue', label: '队列与跟进' },
  { key: 'history', label: '记录' },
  { key: 'settings', label: '设置' },
];
</script>

<template>
  <main class="page">
    <header class="row">
      <h1>求职筛选助手 · 管理面板</h1>
    </header>
    <nav class="tabs">
      <button
        v-for="item in tabs"
        :key="item.key"
        :class="['tab', { active: tab === item.key }]"
        @click="tab = item.key"
      >
        {{ item.label }}
      </button>
    </nav>
    <ProfileCriteriaTab v-if="tab === 'profile'" />
    <section v-else class="card">
      <p class="muted">该页面将在后续任务接入。</p>
    </section>
  </main>
</template>
