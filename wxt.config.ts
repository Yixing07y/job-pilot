import { defineConfig } from 'wxt';

export default defineConfig({
  srcDir: 'src',
  modules: ['@wxt-dev/module-vue'],
  manifest: {
    name: '求职筛选助手',
    description: '基于简历与 AI 的 BOSS 直聘岗位筛选与受控投递助手',
    permissions: ['storage'],
    host_permissions: [
      'https://www.zhipin.com/*',
      'https://*.zhipin.com/*',
      'https://zhipin.com/*',
    ],
    optional_host_permissions: ['https://*/*', 'http://*/*'],
    action: {
      default_title: '求职筛选助手',
    },
  },
});
