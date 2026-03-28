/**
 * In-memory cache with TTL support for registry data
 */

import { CacheEntry } from '../types';

export class Cache {
  private store: Map<string, CacheEntry<unknown>> = new Map();
  private defaultTtl: number;

  constructor(defaultTtl: number = 3600000) {
    this.defaultTtl = defaultTtl;
  }

  get<T>(key: string): T | null {
    const entry = this.store.get(key);
    if (!entry) return null;

    if (this.isExpired(entry)) {
      this.store.delete(key);
      return null;
    }

    return entry.data as T;
  }

  set<T>(key: string, data: T, ttl?: number): void {
    this.store.set(key, {
      data,
      timestamp: Date.now(),
      ttl: ttl ?? this.defaultTtl,
    });
  }

  has(key: string): boolean {
    const entry = this.store.get(key);
    if (!entry) return false;
    if (this.isExpired(entry)) {
      this.store.delete(key);
      return false;
    }
    return true;
  }

  delete(key: string): boolean {
    return this.store.delete(key);
  }

  clear(): void {
    this.store.clear();
  }

  size(): number {
    this.prune();
    return this.store.size;
  }

  keys(): string[] {
    this.prune();
    return [...this.store.keys()];
  }

  /**
   * Remove all expired entries
   */
  prune(): number {
    let pruned = 0;
    for (const [key, entry] of this.store) {
      if (this.isExpired(entry)) {
        this.store.delete(key);
        pruned++;
      }
    }
    return pruned;
  }

  /**
   * Get or set: returns cached value if exists, otherwise calls factory and caches result
   */
  async getOrSet<T>(key: string, factory: () => Promise<T>, ttl?: number): Promise<T> {
    const cached = this.get<T>(key);
    if (cached !== null) return cached;

    const data = await factory();
    this.set(key, data, ttl);
    return data;
  }

  /**
   * Get cache stats
   */
  stats(): { size: number; expired: number } {
    let expired = 0;
    for (const [, entry] of this.store) {
      if (this.isExpired(entry)) expired++;
    }
    return { size: this.store.size, expired };
  }

  private isExpired(entry: CacheEntry<unknown>): boolean {
    return Date.now() - entry.timestamp > entry.ttl;
  }
}

// Singleton instance for module-level caching
let globalCache: Cache | null = null;

export function getGlobalCache(ttl?: number): Cache {
  if (!globalCache) {
    globalCache = new Cache(ttl);
  }
  return globalCache;
}

export function resetGlobalCache(): void {
  globalCache?.clear();
  globalCache = null;
}
