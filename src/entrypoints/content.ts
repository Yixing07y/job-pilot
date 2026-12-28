export default defineContentScript({
  matches: ['https://www.zhipin.com/*', 'https://*.zhipin.com/*'],
  main() {
    console.log('resume-sender content loaded');
  },
});
