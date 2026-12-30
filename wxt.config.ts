import { defineConfig } from 'wxt';

export default defineConfig({
  srcDir: 'src',
  modules: ['@wxt-dev/module-vue'],
  manifest: {
    name: 'JobPilot 求职助手',
    description: '本地优先的 AI BOSS 直聘岗位筛选与受控投递助手',
    permissions: ['storage', 'alarms'],
    host_permissions: [
      'https://www.zhipin.com/*',
      'https://*.zhipin.com/*',
      'https://zhipin.com/*',
    ],
    optional_host_permissions: ['https://*/*', 'http://*/*'],
    action: {
      default_title: 'JobPilot 求职助手',
    },
  },
});
