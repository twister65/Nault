import catalog from '../../assets/release-notes.json';

const storageKey = 'nault-release-notes-acknowledged';
const releases: Record<string, Record<string, string>> = catalog.releases;
const labels: Record<string, { title: string; understood: string }> = catalog.labels;

function stableVersion(version: unknown): version is string {
  return typeof version === 'string' && /^\d+\.\d+\.\d+$/.test(version);
}

function newer(current: string, previous: string): boolean {
  const a = current.split('.').map(Number);
  const b = previous.split('.').map(Number);
  for (let i = 0; i < 3; i++) {
    if (a[i] !== b[i]) return a[i] > b[i];
  }
  return false;
}

export function runningReleaseVersion(): string | null {
  return typeof __NAULT_BUILD_VERSION__ !== 'undefined' && stableVersion(__NAULT_BUILD_VERSION__)
    ? __NAULT_BUILD_VERSION__ : null;
}

export function localizedReleaseNotes(version: string, language: string) {
  const summary = stableVersion(version) ? releases[version] : undefined;
  const lang = Object.prototype.hasOwnProperty.call(labels, language) ? language : 'en';
  return { ...labels[lang], summary: summary?.[lang] || summary?.['en'] || '' };
}

// The first install establishes a baseline. Existing installations without a
// marker get the current note once when this feature is introduced.
export function pendingReleaseNotes(version: string | null, settingsKey: string, storage?: Storage): string | null {
  if (!stableVersion(version) || !releases[version]?.['en']) return null;
  try {
    const store = storage ?? localStorage;
    const previous = store.getItem(storageKey);
    if (stableVersion(previous)) return newer(version, previous) ? version : null;
    if (store.getItem(settingsKey) !== null) return version;
    store.setItem(storageKey, version);
  } catch {
    // Storage restrictions must not prevent wallet startup.
  }
  return null;
}

export function rememberReleaseNotes(version: string, storage?: Storage): void {
  if (!stableVersion(version)) return;
  try {
    const store = storage ?? localStorage;
    const previous = store.getItem(storageKey);
    if (!stableVersion(previous) || newer(version, previous)) store.setItem(storageKey, version);
  } catch {
    // The dialog can still be dismissed when local storage is unavailable.
  }
}
