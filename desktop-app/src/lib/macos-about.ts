/** Static, script-free public About document. Never pass wallet data here. */
function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, char => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[char] as string));
}

export function macAboutWindowOptions() {
  return {
    width: 330,
    height: 258,
    titleBarStyle: 'hiddenInset' as const,
    vibrancy: 'popover' as const,
    visualEffectState: 'followWindow' as const,
    backgroundColor: '#19191B',
    show: false,
    resizable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    webPreferences: {
      partition: 'nault-about',
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      javascript: false,
      webSecurity: true,
      devTools: false
    }
  };
}

export function macAboutDocument(name: string, release: string, electronVersion: string,
  title: string, iconDataUrl: string): string {
  const icon = /^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(iconDataUrl)
    ? `<img src="${iconDataUrl}" alt="" width="58" height="58">` : '';
  return `<!doctype html>
<html><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
<meta name="color-scheme" content="light dark">
<title>${escapeHtml(title)}</title>
<style>
:root { color-scheme: light dark; color: CanvasText; background: transparent; }
body { margin: 0; font: 13px -apple-system, BlinkMacSystemFont, sans-serif; text-align: center; }
.drag { height: 42px; -webkit-app-region: drag; }
main { padding: 5px 16px 16px; }
img { display: block; margin: 0 auto 10px; }
h1 { font-size: 19px; margin: 0 0 6px; font-weight: 650; }
p { margin: 5px 0; line-height: 1.4; }
.credits { font-size: 12px; }
@media (prefers-reduced-transparency: reduce), (prefers-contrast: more), (forced-colors: active) {
  :root { background: Canvas; }
}
</style></head>
<body><div class="drag" aria-hidden="true"></div><main>
${icon}
<h1>${escapeHtml(name)}</h1>
<p>v${escapeHtml(release)} · Electron ${escapeHtml(electronVersion)}</p>
<p class="credits">Twister32 · MIT</p>
<p class="credits">github.com/twister65/Nault</p>
</main></body></html>`;
}
