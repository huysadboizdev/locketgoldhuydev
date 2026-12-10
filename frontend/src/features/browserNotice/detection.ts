export type InAppBrowser = {
  app: 'Zalo' | 'Messenger';
  platform: 'ios' | 'android' | 'other';
};

export function detectInAppBrowser(userAgent: string, maxTouchPoints = 0): InAppBrowser | null {
  const app = /\bZalo(?:[\s/;]|$)/i.test(userAgent) ? 'Zalo'
    : /\b(?:Messenger(?:ForiOS)?|Orca-Android)\b/i.test(userAgent) ? 'Messenger' : null;
  if (!app) return null;
  const platform = /iPhone|iPad|iPod/i.test(userAgent) || /Macintosh/i.test(userAgent) && maxTouchPoints > 1 ? 'ios'
    : /Android/i.test(userAgent) ? 'android' : 'other';
  return {app, platform};
}
