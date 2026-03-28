import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { Cache, getGlobalCache, resetGlobalCache } from '../../src/utils/cache';

describe('Cache', () => {
  let cache: Cache;

  beforeEach(() => {
    cache = new Cache(1000); // 1 second TTL
  });

  describe('basic operations', () => {
    it('should store and retrieve values', () => {
      cache.set('key1', 'value1');
      expect(cache.get('key1')).toBe('value1');
    });

    it('should return null for missing keys', () => {
      expect(cache.get('nonexistent')).toBeNull();
    });

    it('should store objects', () => {
      const obj = { name: 'test', count: 42 };
      cache.set('obj', obj);
      expect(cache.get('obj')).toEqual(obj);
    });

    it('should store arrays', () => {
      const arr = [1, 2, 3];
      cache.set('arr', arr);
      expect(cache.get('arr')).toEqual(arr);
    });

    it('should store null values', () => {
      cache.set('null', null);
      // null values return null, which is same as cache miss
      expect(cache.get('null')).toBeNull();
    });

    it('should overwrite existing values', () => {
      cache.set('key', 'old');
      cache.set('key', 'new');
      expect(cache.get('key')).toBe('new');
    });
  });

  describe('has', () => {
    it('should return true for existing keys', () => {
      cache.set('key', 'value');
      expect(cache.has('key')).toBe(true);
    });

    it('should return false for missing keys', () => {
      expect(cache.has('nonexistent')).toBe(false);
    });
  });

  describe('delete', () => {
    it('should delete existing keys', () => {
      cache.set('key', 'value');
      expect(cache.delete('key')).toBe(true);
      expect(cache.get('key')).toBeNull();
    });

    it('should return false for non-existing keys', () => {
      expect(cache.delete('nonexistent')).toBe(false);
    });
  });

  describe('clear', () => {
    it('should remove all entries', () => {
      cache.set('a', 1);
      cache.set('b', 2);
      cache.clear();
      expect(cache.size()).toBe(0);
      expect(cache.get('a')).toBeNull();
    });
  });

  describe('size', () => {
    it('should return correct count', () => {
      expect(cache.size()).toBe(0);
      cache.set('a', 1);
      expect(cache.size()).toBe(1);
      cache.set('b', 2);
      expect(cache.size()).toBe(2);
    });
  });

  describe('keys', () => {
    it('should return all active keys', () => {
      cache.set('a', 1);
      cache.set('b', 2);
      expect(cache.keys()).toContain('a');
      expect(cache.keys()).toContain('b');
    });
  });

  describe('TTL expiration', () => {
    it('should expire entries after TTL', () => {
      vi.useFakeTimers();
      const shortCache = new Cache(100); // 100ms TTL
      shortCache.set('key', 'value');

      expect(shortCache.get('key')).toBe('value');

      vi.advanceTimersByTime(150);
      expect(shortCache.get('key')).toBeNull();

      vi.useRealTimers();
    });

    it('should not expire entries before TTL', () => {
      vi.useFakeTimers();
      const shortCache = new Cache(100);
      shortCache.set('key', 'value');

      vi.advanceTimersByTime(50);
      expect(shortCache.get('key')).toBe('value');

      vi.useRealTimers();
    });

    it('should support custom TTL per entry', () => {
      vi.useFakeTimers();
      cache.set('short', 'value', 50);
      cache.set('long', 'value', 200);

      vi.advanceTimersByTime(100);
      expect(cache.get('short')).toBeNull();
      expect(cache.get('long')).toBe('value');

      vi.useRealTimers();
    });

    it('should clean expired in has()', () => {
      vi.useFakeTimers();
      cache.set('key', 'value', 50);

      vi.advanceTimersByTime(100);
      expect(cache.has('key')).toBe(false);

      vi.useRealTimers();
    });
  });

  describe('prune', () => {
    it('should remove expired entries', () => {
      vi.useFakeTimers();
      cache.set('a', 1, 50);
      cache.set('b', 2, 200);
      cache.set('c', 3, 50);

      vi.advanceTimersByTime(100);
      const pruned = cache.prune();

      expect(pruned).toBe(2);
      expect(cache.size()).toBe(1);
      expect(cache.get('b')).toBe(2);

      vi.useRealTimers();
    });

    it('should return 0 when nothing expired', () => {
      cache.set('a', 1);
      expect(cache.prune()).toBe(0);
    });
  });

  describe('getOrSet', () => {
    it('should return cached value if exists', async () => {
      cache.set('key', 'cached');
      const factory = vi.fn().mockResolvedValue('fresh');

      const result = await cache.getOrSet('key', factory);
      expect(result).toBe('cached');
      expect(factory).not.toHaveBeenCalled();
    });

    it('should call factory if not cached', async () => {
      const factory = vi.fn().mockResolvedValue('fresh');

      const result = await cache.getOrSet('key', factory);
      expect(result).toBe('fresh');
      expect(factory).toHaveBeenCalledTimes(1);
    });

    it('should cache the factory result', async () => {
      const factory = vi.fn().mockResolvedValue('fresh');

      await cache.getOrSet('key', factory);
      expect(cache.get('key')).toBe('fresh');
    });

    it('should use custom TTL', async () => {
      vi.useFakeTimers();
      const factory = vi.fn().mockResolvedValue('fresh');

      await cache.getOrSet('key', factory, 50);
      vi.advanceTimersByTime(100);
      expect(cache.get('key')).toBeNull();

      vi.useRealTimers();
    });
  });

  describe('stats', () => {
    it('should return correct stats', () => {
      vi.useFakeTimers();
      cache.set('a', 1, 50);
      cache.set('b', 2, 200);

      vi.advanceTimersByTime(100);
      const stats = cache.stats();

      expect(stats.size).toBe(2);
      expect(stats.expired).toBe(1);

      vi.useRealTimers();
    });
  });

  describe('global cache', () => {
    afterEach(() => {
      resetGlobalCache();
    });

    it('should return singleton instance', () => {
      const c1 = getGlobalCache();
      const c2 = getGlobalCache();
      expect(c1).toBe(c2);
    });

    it('should reset properly', () => {
      const c1 = getGlobalCache();
      c1.set('key', 'value');
      resetGlobalCache();
      const c2 = getGlobalCache();
      expect(c2.get('key')).toBeNull();
    });
  });
});
