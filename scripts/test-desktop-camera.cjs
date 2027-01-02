'use strict';
// Actual Electron renderer + main-process permission policy, with virtual hardware
// and fresh test profile only. Run after desktop:build, under Xvfb on Linux.
const { _electron } = require('playwright');
const { expect } = require('@playwright/test');
const assert = require('node:assert/strict');
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');

(async () => {
  const root = path.resolve(__dirname, '..');
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'nault-camera-'));
  let electron;
  try {
    electron = await _electron.launch({
      cwd: root,
      args: [root, `--user-data-dir=${profile}`, '--use-fake-device-for-media-stream', '--no-sandbox'],
      // Do not use --use-fake-ui-for-media-stream: it could bypass the permission policy.
      env: { ...process.env, XDG_CONFIG_HOME: profile },
      timeout: 60000,
    });
    const page = await electron.firstWindow();
    const duplicateCameraWarnings = [];
    page.on('console', message => {
      if (message.text().includes('Setting the same device is not allowed.')) duplicateCameraWarnings.push(message.text());
    });
    await page.waitForLoadState('domcontentloaded');
    const balanceCamera = page.locator('.nano-card.is-wallet .balance-qr-button');
    await expect(balanceCamera).toBeEnabled({ timeout: 30000 });
    await expect(page.locator('zxing-scanner')).toHaveCount(0);
    const originatingUrl = page.url();
    await balanceCamera.click();
    const scanner = page.locator('ngb-modal-window.scanner-modal app-qr-modal');
    await expect(scanner).toBeVisible();
    await expect(page).toHaveURL(originatingUrl);
    const video = scanner.locator('video');
    await expect.poll(() => video.evaluate(v =>
      v.srcObject?.getVideoTracks()[0]?.readyState), { timeout: 30000 }).toBe('live');
    const camera = scanner.locator('select');
    await expect(camera).toBeEnabled();
    await expect(camera).not.toHaveValue('');
    const track = await video.evaluateHandle(v => v.srcObject.getVideoTracks()[0]);
    await camera.dispatchEvent('change');
    assert.equal(await video.evaluate((v, active) => v.srcObject.getVideoTracks()[0] === active, track), true,
      'Reselecting the active camera must not replace the stream');
    await scanner.locator('.qr-scanner-cancel').click();
    await expect(scanner).toHaveCount(0);
    await expect(page).toHaveURL(originatingUrl);
    await expect.poll(() => track.evaluate(t => t.readyState)).toBe('ended');
    await track.dispose();
    await expect(page.locator('zxing-scanner')).toHaveCount(0);
    // The setup file-import button retains its dedicated scanner route.
    // Select it explicitly; cancellation of the balance modal no longer navigates.
    await page.evaluate(() => { location.hash = '/configure-wallet'; });
    await expect(page).toHaveURL(/#\/configure-wallet/);
    await page.locator('app-configure-wallet button.wallet-option.restore-wallet-option').click();
    const importCamera = page.locator('.wallet-transfer-qr-button');
    await expect(importCamera).toBeEnabled();
    await importCamera.click();
    await expect(page).toHaveURL(/#\/qr-scan\/wallet/);
    const importScanner = page.locator('app-qr-scan');
    const importVideo = importScanner.locator('video');
    await expect.poll(() => importVideo.evaluate(v =>
      v.srcObject?.getVideoTracks()[0]?.readyState), { timeout: 30000 }).toBe('live');
    const importTrack = await importVideo.evaluateHandle(v => v.srcObject.getVideoTracks()[0]);
    await importScanner.locator('.qr-scanner-cancel').click();
    await expect(page).toHaveURL(/#\/configure-wallet/);
    await expect(importCamera).toBeEnabled();
    await expect.poll(() => importTrack.evaluate(t => t.readyState)).toBe('ended');
    await importTrack.dispose();
    await expect(page.locator('zxing-scanner')).toHaveCount(0);
    // Camera entitlement must not implicitly grant the microphone or mixed capture.
    for (const constraints of [{ audio: true }, { audio: true, video: true }]) {
      const denied = await page.evaluate(async constraints => {
        try {
          const stream = await navigator.mediaDevices.getUserMedia(constraints);
          stream.getTracks().forEach(track => track.stop());
          return false;
        } catch (error) { return error.name === 'NotAllowedError'; }
      }, constraints);
      assert.equal(denied, true, 'Unexpected audio permission');
    }
    await page.evaluate(() => {
      Object.defineProperty(navigator.mediaDevices, 'enumerateDevices', { value: async () => [{ kind: 'audioinput' }] });
      navigator.mediaDevices.dispatchEvent(new Event('devicechange'));
    });
    await expect(importCamera).toBeDisabled();
    await expect(balanceCamera).toBeDisabled();
    await expect(page.locator('zxing-scanner')).toHaveCount(0);
    assert.deepEqual(duplicateCameraWarnings, [], 'Redundant ZXing camera assignment');
    console.log('Electron virtual camera: balance modal preserves URL, both scanners release video, audio denied, no-camera controls disabled');
  } finally {
    await electron?.close();
    fs.rmSync(profile, { recursive: true, force: true });
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
