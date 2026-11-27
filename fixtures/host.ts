// SPDX-License-Identifier: AGPL-3.0-or-later
// Test-only. Start the original Go CLI on an ephemeral loopback port and
// exchange in-memory requests with its Tune page. No opened images go to disk.
import { execFile, spawn } from 'node:child_process';
import { once } from 'node:events';
import { readdirSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { promisify } from 'node:util';

const run = promisify(execFile);
export type HostKind = 'toyota' | 'yamaha';
export type HostPost = (path: string, body: Uint8Array) => Promise<Response>;

export function hostCheckout(kind: HostKind): string | undefined {
  return kind === 'toyota' ? process.env.TUNERBRO_YOTAFLASH : process.env.TUNERBRO_YAMAFLASH;
}

// Optional parity fixtures are read directly from a supplied host checkout.
export function hostXdfs(platform: HostKind) {
  const root = hostCheckout(platform)
  if (!root) return []
  const dir = join(root, 'internal/tune', platform === 'toyota' ? 'xdfs' : '')
  return readdirSync(dir)
    .filter(file => platform === 'yamaha' ? file === 'tenere.xdf' : file.endsWith('.xdf'))
    .sort()
    .map(file => ({ platform, file, path: join(dir, file) }))
}

export async function withHost<T>(kind: HostKind, fn: (post: HostPost, base: string) => Promise<T>): Promise<T> {
  const checkout = hostCheckout(kind);
  if (!checkout) throw new Error('Missing host checkout for ' + kind);
  const cli = kind === 'toyota' ? 'yotaflash' : 'yamaflash';
  const dir = await mkdtemp(join(tmpdir(), 'tunerbro-host-'));
  try {
    const binary = join(dir, cli + (process.platform === 'win32' ? '.exe' : ''));
    await run('go', ['build', '-o', binary, './cmd/' + cli], { cwd: resolve(checkout), timeout: 90_000 });
    const child = spawn(binary, ['-web', '-no-browser', '-port', '0'], {
      cwd: dir, env: { ...process.env, YOTAFLASH_STATE_DIR: dir },
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    const ended = once(child, 'exit');
    const lines = createInterface({ input: child.stdout });
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const [line] = await Promise.race([
        once(lines, 'line'),
        ended.then(() => { throw new Error('The host exited before opening its Tune page.'); }),
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(new Error('The host did not report its loopback port.')), 15_000);
        }),
      ]);
      const base = String(line).match(/\b(http:\/\/127\.0\.0\.1:\d+\/)$/)?.[1];
      if (!base) throw new Error('The host did not advertise a loopback address.');
      const page = await fetch(base, {redirect: 'error', signal: AbortSignal.timeout(10_000)});
      const token = (await page.text()).match(/name="yf-token" content="([^"]+)"/)?.[1];
      if (!token) throw new Error('The host page did not provide a session token.');
      return await fn(async (path, body) => {
        const url = new URL(path, base);
        if (url.origin !== new URL(base).origin || !url.pathname.startsWith('/api/tune/')) {
          throw new Error('The host fixture accepts local Tune endpoints only.');
        }
        const response = await fetch(url, {
          method: 'POST', body: new Uint8Array(body), redirect: 'error',
          signal: AbortSignal.timeout(20_000),
          headers: { 'X-YF-Token': token, 'Content-Type': 'application/octet-stream' },
        });
        if (!response.ok) throw new Error('The host rejected ' + url.pathname + ' with HTTP ' + response.status);
        return response;
      }, base);
    } finally {
      clearTimeout(timer);
      lines.close();
      child.kill();
      await ended;
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
