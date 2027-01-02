'use strict';

// Read-only lab inventory. This is intentionally not an unlock implementation:
// an advertised TPM is not proof of hardware-backed, user-authorized key use.
const fs = require('node:fs');
const { execFileSync } = require('node:child_process');
const { win32 } = require('node:path');

const WINDOWS_QUERY = [
  "$ErrorActionPreference = 'Stop'",
  "$items = @(Get-CimInstance -Namespace 'root/CIMV2/Security/MicrosoftTpm' -ClassName Win32_Tpm |",
  "ForEach-Object { [pscustomobject]@{spec = $_.SpecVersion; enabled = $_.IsEnabled_InitialValue; activated = $_.IsActivated_InitialValue} })",
  "ConvertTo-Json -InputObject $items -Compress"
].join('\n');

function result(platform, status, reason, extra = {}) {
  return { platform, status, reason, ...extra, unlockImplemented: false, hardwareBindingVerified: false };
}

function probeLinux(io = fs) {
  let names;
  try {
    names = io.readdirSync('/sys/class/tpm').filter(name => /^tpm\d+$/.test(name));
  } catch (error) {
    return result('linux', error.code === 'ENOENT' ? 'unavailable' : 'unknown', 'sysfs-unavailable');
  }
  if (!names.length) return result('linux', 'unavailable', 'no-tpm-reported');
  let knownVersion = false;
  let unknownVersion = false;
  let tpm2 = false;
  for (const name of names) {
    let version;
    try {
      version = io.readFileSync('/sys/class/tpm/' + name + '/tpm_version_major', 'utf8').trim();
    } catch {
      unknownVersion = true;
      continue;
    }
    if (version === '1' || version === '2') knownVersion = true;
    else unknownVersion = true;
    if (version !== '2') continue;
    tpm2 = true;
    try {
      const rm = '/dev/tpmrm' + name.slice(3);
      if (!io.statSync(rm).isCharacterDevice()) continue;
      io.accessSync(rm, fs.constants.R_OK | fs.constants.W_OK);
      return result('linux', 'candidate', 'tpm2-resource-manager-accessible', { tpm2Reported: true });
    } catch {
      // Do not open the raw TPM, request sudo or alter device permissions.
    }
  }
  if (tpm2) return result('linux', 'unavailable', 'resource-manager-not-accessible', { tpm2Reported: true });
  return result('linux', knownVersion && !unknownVersion ? 'unavailable' : 'unknown',
    knownVersion && !unknownVersion ? 'tpm2-not-reported' : 'version-unknown');
}

function probeWindows(run = execFileSync, systemRoot = process.env.SystemRoot) {
  if (!systemRoot || !/^[A-Za-z]:\\/.test(systemRoot)) {
    return result('win32', 'unknown', 'system-root-unavailable');
  }
  try {
    const powershell = win32.join(systemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
    const raw = run(powershell, ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command', WINDOWS_QUERY], {
      encoding: 'utf8', timeout: 10000, maxBuffer: 16384, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe']
    });
    const items = JSON.parse(raw.trim().replace(/^\uFEFF/, ''));
    if (!Array.isArray(items) || items.some(item => !item || typeof item.spec !== 'string' ||
      typeof item.enabled !== 'boolean' || typeof item.activated !== 'boolean')) {
      return result('win32', 'unknown', 'invalid-provider-response');
    }
    const tpm2 = items.filter(item => /^2\.0(?:\s*,|\s*$)/.test(item.spec.trim()));
    if (tpm2.some(item => item.enabled && item.activated)) {
      return result('win32', 'candidate', 'tpm2-enabled-and-activated', { tpm2Reported: true });
    }
    if (tpm2.length) {
      return result('win32', 'unavailable', 'tpm2-disabled-or-inactive', { tpm2Reported: true });
    }
    if (!items.length || items.every(item => /^1\.2(?:\s*,|\s*$)/.test(item.spec.trim()))) {
      return result('win32', 'unavailable', 'tpm2-not-reported');
    }
    return result('win32', 'unknown', 'version-unknown');
  } catch {
    // WMI access can be unavailable for an ordinary Windows account.
    // Do not print exception output (it may contain machine-specific data).
    return result('win32', 'unknown', 'provider-query-failed');
  }
}

function probe(platform = process.platform) {
  if (platform === 'linux') return probeLinux();
  if (platform === 'win32') return probeWindows();
  return result(platform, 'unavailable', 'unsupported-platform');
}

if (require.main === module) {
  console.log(JSON.stringify(probe(), null, 2));
}
module.exports = { probe, probeLinux, probeWindows };
