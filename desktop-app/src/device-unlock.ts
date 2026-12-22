import { execFile } from 'child_process';
import { join } from 'path';

let busy = false;

function encode(bytes: Buffer): string {
  return bytes.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function decode(value: unknown, min: number, max: number): Buffer {
  if (typeof value !== 'string' || value.length > 1400) throw new Error('Invalid unlock input');
  const bytes = Buffer.from(value, 'base64');
  if (bytes.length < min || bytes.length > max || encode(bytes) !== value) {
    throw new Error('Invalid unlock input');
  }
  return bytes;
}

export async function runDeviceUnlock(action: unknown, reason: string, id?: unknown, salt?: unknown) {
  if (action !== 'available' && action !== 'create' && action !== 'open') throw new Error('Invalid action');
  if (busy) throw new Error('Device unlock in progress');
  const input = {
    action,
    reason,
    id: action === 'open' ? decode(id, 66, 1050).toString('base64') : undefined,
    salt: action !== 'available' ? decode(salt, 32, 32).toString('base64') : undefined,
  };
  busy = true;
  try {
    const raw = await new Promise<string>((resolve, reject) => {
      const fail = () => reject(new Error('Device authentication unavailable or cancelled'));
      const child = execFile(join(process.resourcesPath, '..', 'Helpers', 'Nault Unlock.app', 'Contents', 'MacOS', 'Nault'), [],
        { timeout: 60000, maxBuffer: 4096, encoding: 'utf8', env: {} },
        (error, stdout) => error ? fail() : resolve(stdout));
      if (!child.stdin) return fail();
      child.stdin.on('error', fail);
      child.stdin.end(JSON.stringify(input));
    });
    const result = JSON.parse(raw);
    if (action === 'available') return { available: result.available === 'yes' };
    const handle = encode(Buffer.from(result.id, 'base64'));
    const output = encode(Buffer.from(result.output, 'base64'));
    decode(handle, 66, 1050);
    decode(output, 32, 32);
    if (action === 'open' && handle !== id) throw new Error('Invalid handle');
    return { id: handle, output };
  } finally {
    busy = false;
  }
}