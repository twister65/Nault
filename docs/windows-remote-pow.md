# Windows Electron: remote-only PoW

Windows desktop builds automatically use the existing remote-only Angular profile (historically named `macos-remote-pow`), independent of signing. The same profile remains enabled for signed macOS builds. Linux and production PWA retain local CPU/WebGL support where the platform supports it.

- Windows does not bundle the local PoW scripts, CPU worker or WASM assets. Old CPU/GPU settings migrate to Best; remote failure never falls back to local CPU/GPU.
- Best, External – Nano.to (API key), External – Selected Server and External – Custom Server remain available. The remote-only profile rejects literal loopback PoW endpoints; a separate network server is supported. Normal wallet RPC settings are unchanged.
- Windows release CI checks the renderer after compilation and again inside the packaged application's ASAR before uploading the installer. The packaging hook also rejects a renderer built for the wrong target.

## Builds

On Windows run the existing `npm run desktop:build-local` or `npm run desktop:build` followed by `npm run desktop:local`. No Windows signing configuration is needed to enforce remote PoW.

For an explicitly supported cross-build setup on a non-Windows host, use `NAULT_WINDOWS_REMOTE_POW=1` for the desktop renderer build, then target Windows only with Electron Builder. Build Linux separately without that flag. Do not reuse one renderer for the legacy combined Windows/Linux publish command: the target-policy guard rejects a mismatched renderer. The official GitHub release workflow already builds per platform.

## Manual validation before release

1. On Windows 10 and 11, open Application Settings > Wallet Settings > PoW Source. Only Best and the three remote sources should be present.
2. Upgrade a disposable profile previously configured for CPU or GPU PoW; verify that it starts in Best.
3. Configure and test the selected and custom server options and Nano.to (using a test key). Unavailable services must not cause CPU/GPU fallback. Do not use production wallet credentials in CI.
4. Check that Linux and PWA retain the local CPU/WebGL settings and the external options; checks of PoW availability remain conditional on browser/hardware support.

No version, signing or notarization configuration is changed.
