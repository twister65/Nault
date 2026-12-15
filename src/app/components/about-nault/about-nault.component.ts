import { Component, OnDestroy, OnInit, signal, VERSION } from '@angular/core';
import { environment } from 'environments/environment';

// Validate an embedded build-time identifier before showing or linking to it.
// Angular's --define injects the checked-out SHA in the application bundle.
export function readBuildCommit(metadata: unknown): string | null {
  const sha = metadata !== null && typeof metadata === 'object'
    ? (metadata as { commit?: unknown }).commit : null;
  return typeof sha === 'string' && /^[a-f0-9]{40}$/i.test(sha)
    ? sha.toLowerCase() : null;
}

// Only display a valid build-time release version; never trust runtime URLs.
export function readBuildVersion(metadata: unknown): string | null {
  const value = metadata !== null && typeof metadata === 'object'
    ? (metadata as { version?: unknown }).version : null;
  return typeof value === 'string' && /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(value)
    ? value : null;
}

// Use the origin of the running PWA instead of hard-coding a deployment URL.
// The Electron renderer can use file:// and must not display it as a PWA domain.
export function readPwaDomain(isDesktop: boolean, location: Pick<Location, 'protocol' | 'hostname'> | null): string | null {
  if (isDesktop || !location || (location.protocol !== 'https:' && location.protocol !== 'http:')) return null;
  const hostname = location.hostname.trim();
  return hostname || null;
}

// Electron exposes only its version string through the isolated preload.
// Angular VERSION.full is the version actually bundled, not a package range.
export function readFrameworkVersion(isDesktop: boolean, electronVersion: unknown): string | null {
  return readBuildVersion({ version: isDesktop ? electronVersion : VERSION.full });
}

// Construct links only from validated versions and fixed official hosts.
export function readReleaseUrl(version: unknown): string | null {
  const valid = readBuildVersion({ version });
  return valid ? `https://github.com/twister65/Nault/releases/tag/v${valid}` : null;
}

export function readFrameworkUrl(isDesktop: boolean, version: unknown): string | null {
  const valid = readBuildVersion({ version });
  if (!valid) return null;
  return isDesktop
    ? `https://github.com/electron/electron/releases/tag/v${valid}`
    : `https://github.com/angular/angular/releases/tag/v${valid}`;
}

export type ReleaseStatus = 'latest' | 'not-latest' | 'unverified';
type ReleaseRepository = 'twister65/Nault' | 'angular/angular';

export function versionStatus(installed: string | null, latest: string | null): ReleaseStatus {
  if (!installed || !latest) return 'unverified';
  return installed === latest ? 'latest' : 'not-latest';
}

// GitHub's /latest endpoint excludes drafts and prereleases. Never trust a
// response-provided URL or send wallet data, cookies or authorization headers.
export async function fetchLatestRelease(repository: ReleaseRepository, signal: AbortSignal,
  request: typeof fetch = fetch): Promise<string | null> {
  const url = repository === 'twister65/Nault'
    ? 'https://api.github.com/repos/twister65/Nault/releases/latest'
    : 'https://api.github.com/repos/angular/angular/releases/latest';
  try {
    const response = await request(url, {
      method: 'GET', credentials: 'omit', referrerPolicy: 'no-referrer',
      redirect: 'error', cache: 'no-cache', signal
    });
    if (!response.ok || signal.aborted) return null;
    const release: unknown = await response.json();
    if (signal.aborted || !release || typeof release !== 'object') return null;
    const { tag_name, draft, prerelease } = release as {
      tag_name?: unknown; draft?: unknown; prerelease?: unknown;
    };
    return draft === false && prerelease === false && typeof tag_name === 'string'
      && /^v\d+\.\d+\.\d+$/.test(tag_name) && tag_name === tag_name.trim()
      ? tag_name.slice(1) : null;
  } catch {
    // Offline, timeout, API rate limit, or invalid data: do not report outdated.
    return null;
  }
}

@Component({
  selector: 'app-about-nault',
  templateUrl: './about-nault.component.html',
  standalone: false,
  styles: [`
    .version-status {
      display: inline-block;
      width: 0.65em;
      height: 0.65em;
      margin-inline-start: 0.45em;
      border-radius: 50%;
      vertical-align: middle;
      background-color: #6b7280;
    }
    .version-status[data-status="latest"] { background-color: #22a653; }
    .version-status[data-status="not-latest"] { background-color: #e5484d; }
  `]
})
export class AboutNaultComponent implements OnInit, OnDestroy {
  readonly isDesktop = environment.desktop;
  readonly applicationTypeKey = this.isDesktop ? 'about-nault.platform-desktop' : 'about-nault.platform-pwa';
  readonly frameworkName = this.isDesktop ? 'Electron' : 'Angular';
  frameworkVersion: string | null = null;
  frameworkUrl: string | null = null;
  pwaDomain: string | null = null;
  releaseVersion: string | null = null;
  releaseUrl: string | null = null;
  readonly latestNault = signal<string | null>(null);
  readonly latestAngular = signal<string | null>(null);
  readonly versionStatus = versionStatus;
  private readonly releaseCheck = new AbortController();
  commitShort: string | null = null;
  commitUrl: string | null = null;

  ngOnInit(): void {
    this.frameworkVersion = readFrameworkVersion(this.isDesktop,
      typeof window === 'undefined' ? undefined : window.naultDesktop?.electronVersion);
    this.frameworkUrl = readFrameworkUrl(this.isDesktop, this.frameworkVersion);
    this.pwaDomain = readPwaDomain(this.isDesktop, typeof window === 'undefined' ? null : window.location);
    // This is compiled into the JavaScript served by the PWA or Electron;
    // never fetch a separate JSON asset whose availability/cache may differ.
    // 'typeof' also permits isolated tests without a build replacement.
    const buildSha = typeof __NAULT_BUILD_COMMIT__ === 'undefined'
      ? null : __NAULT_BUILD_COMMIT__;
    const buildVersion = typeof __NAULT_BUILD_VERSION__ === 'undefined'
      ? null : __NAULT_BUILD_VERSION__;
    this.releaseVersion = readBuildVersion({ version: buildVersion });
    this.releaseUrl = readReleaseUrl(this.releaseVersion);
    const sha = readBuildCommit({ commit: buildSha });
    this.commitShort = sha ? sha.slice(0, 7) : null;
    this.commitUrl = sha ? `https://github.com/twister65/Nault/commit/${sha}` : null;
    void this.checkLatestVersions();
  }

  private async checkLatestVersions(): Promise<void> {
    const { signal } = this.releaseCheck;
    const timer = setTimeout(() => this.releaseCheck.abort(), 5000);
    const checks: Promise<void>[] = [];
    if (this.releaseVersion) {
      checks.push(fetchLatestRelease('twister65/Nault', signal).then(latest => {
        if (!signal.aborted) this.latestNault.set(latest);
      }));
    }
    if (!this.isDesktop && this.frameworkVersion) {
      checks.push(fetchLatestRelease('angular/angular', signal).then(latest => {
        if (!signal.aborted) this.latestAngular.set(latest);
      }));
    }
    try {
      await Promise.all(checks);
    } finally {
      clearTimeout(timer);
    }
  }

  ngOnDestroy(): void {
    this.releaseCheck.abort();
  }
}
