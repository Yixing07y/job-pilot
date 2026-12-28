import { browser } from 'wxt/browser';

export async function ensureAiPermission(baseUrl: string): Promise<boolean> {
  try {
    const url = new URL(baseUrl);
    const origin = `${url.protocol}//${url.host}/*`;
    const has = await browser.permissions.contains({ origins: [origin] });
    if (has) return true;
    return await browser.permissions.request({ origins: [origin] });
  } catch {
    return false;
  }
}
