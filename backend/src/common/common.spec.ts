import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { TtlCache } from './ttl-cache';
import { fetchWithTimeout } from './http';

describe('TtlCache', () => {
  it('reuses a value until it expires', async () => {
    let time = 0;
    let calls = 0;
    const cache = new TtlCache<number>(1000, 10, () => time);
    const load = async () => ++calls;
    assert.equal(await cache.get('a', load), 1);
    assert.equal(await cache.get('a', load), 1);
    time = 1001;
    assert.equal(await cache.get('a', load), 2);
  });

  it('shares one pending call between concurrent callers', async () => {
    let calls = 0;
    const cache = new TtlCache<number>(1000);
    const load = async () => ++calls;
    const [a, b] = await Promise.all([cache.get('k', load), cache.get('k', load)]);
    assert.equal(a, b);
    assert.equal(calls, 1);
  });

  it('does not cache failures', async () => {
    let calls = 0;
    const cache = new TtlCache<number>(1000);
    const load = async () => {
      if (++calls === 1) throw new Error('boom');
      return calls;
    };
    await assert.rejects(cache.get('k', load), /boom/);
    assert.equal(await cache.get('k', load), 2);
  });

  it('evicts the oldest entry past the size cap', async () => {
    const cache = new TtlCache<number>(1000, 2);
    await cache.get('a', async () => 1);
    await cache.get('b', async () => 2);
    await cache.get('c', async () => 3);
    assert.equal(cache.size, 2);
    let reloaded = false;
    await cache.get('a', async () => ((reloaded = true), 9));
    assert.ok(reloaded);
  });
});

describe('fetchWithTimeout', () => {
  it('aborts a request that never answers', async () => {
    const original = globalThis.fetch;
    globalThis.fetch = ((_url: string, init?: RequestInit) =>
      new Promise((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => reject(init.signal!.reason));
      })) as typeof fetch;
    // AbortSignal.timeout's timer is unref'd, so something must keep the event loop alive meanwhile.
    const keepAlive = setInterval(() => {}, 10);
    try {
      await assert.rejects(fetchWithTimeout('http://x', {}, 20), /timed out after 20 ms/);
    } finally {
      clearInterval(keepAlive);
      globalThis.fetch = original;
    }
  });
});
