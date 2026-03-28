/**
 * npm Registry API Client
 *
 * Fetches package metadata from the npm registry for health and license analysis.
 */

import { RegistryPackageInfo } from '../types';
import { Cache } from './cache';

const NPM_REGISTRY_URL = 'https://registry.npmjs.org';
const NPM_API_URL = 'https://api.npmjs.org';

export interface RegistryClientOptions {
  registryUrl?: string;
  cache?: Cache;
  timeout?: number;
  offline?: boolean;
}

export class RegistryClient {
  private registryUrl: string;
  private cache: Cache;
  private timeout: number;
  private offline: boolean;

  constructor(options: RegistryClientOptions = {}) {
    this.registryUrl = options.registryUrl ?? NPM_REGISTRY_URL;
    this.cache = options.cache ?? new Cache();
    this.timeout = options.timeout ?? 10000;
    this.offline = options.offline ?? false;
  }

  /**
   * Get package info for a specific version
   */
  async getPackageInfo(name: string, version?: string): Promise<RegistryPackageInfo | null> {
    if (this.offline) return null;

    const cacheKey = `pkg:${name}:${version ?? 'latest'}`;
    const cached = this.cache.get<RegistryPackageInfo>(cacheKey);
    if (cached) return cached;

    try {
      const url = version
        ? `${this.registryUrl}/${encodePackageName(name)}/${version}`
        : `${this.registryUrl}/${encodePackageName(name)}/latest`;

      const response = await fetchWithTimeout(url, this.timeout);
      if (!response.ok) return null;

      const data = await response.json() as Record<string, unknown>;
      const info = parsePackageInfo(data, name);
      this.cache.set(cacheKey, info);
      return info;
    } catch {
      return null;
    }
  }

  /**
   * Get full package metadata (all versions)
   */
  async getPackageMetadata(name: string): Promise<PackageMetadata | null> {
    if (this.offline) return null;

    const cacheKey = `meta:${name}`;
    const cached = this.cache.get<PackageMetadata>(cacheKey);
    if (cached) return cached;

    try {
      const url = `${this.registryUrl}/${encodePackageName(name)}`;
      const response = await fetchWithTimeout(url, this.timeout);
      if (!response.ok) return null;

      const data = await response.json() as Record<string, unknown>;
      const meta = parsePackageMetadata(data, name);
      this.cache.set(cacheKey, meta);
      return meta;
    } catch {
      return null;
    }
  }

  /**
   * Get weekly download count for a package
   */
  async getDownloads(name: string): Promise<number | null> {
    if (this.offline) return null;

    const cacheKey = `downloads:${name}`;
    const cached = this.cache.get<number>(cacheKey);
    if (cached !== null) return cached;

    try {
      const url = `${NPM_API_URL}/downloads/point/last-week/${encodePackageName(name)}`;
      const response = await fetchWithTimeout(url, this.timeout);
      if (!response.ok) return null;

      const data = await response.json() as { downloads?: number };
      const downloads = data.downloads ?? null;
      if (downloads !== null) {
        this.cache.set(cacheKey, downloads);
      }
      return downloads;
    } catch {
      return null;
    }
  }

  /**
   * Batch fetch package info
   */
  async batchGetPackageInfo(
    packages: Array<{ name: string; version?: string }>,
    concurrency: number = 5,
  ): Promise<Map<string, RegistryPackageInfo | null>> {
    const results = new Map<string, RegistryPackageInfo | null>();
    const chunks = chunkArray(packages, concurrency);

    for (const chunk of chunks) {
      const promises = chunk.map(async (pkg) => {
        const info = await this.getPackageInfo(pkg.name, pkg.version);
        results.set(`${pkg.name}@${pkg.version ?? 'latest'}`, info);
      });
      await Promise.all(promises);
    }

    return results;
  }
}

// ─── Internal Types ──────────────────────────────────────────

export interface PackageMetadata {
  name: string;
  description: string;
  license: string | null;
  maintainers: string[];
  versions: string[];
  latestVersion: string;
  lastPublish: string;
  repository: string | null;
  deprecated: boolean | string;
  created: string;
}

// ─── Parser Helpers ──────────────────────────────────────────

function parsePackageInfo(data: Record<string, unknown>, name: string): RegistryPackageInfo {
  const maintainers = Array.isArray(data.maintainers)
    ? (data.maintainers as Array<{ name?: string }>).map(m => m.name ?? 'unknown')
    : [];

  const time = data.time as Record<string, string> | undefined;
  const version = (data.version as string) ?? 'unknown';
  const lastPublish = time?.[version] ?? time?.modified ?? '';

  const repo = data.repository as { url?: string } | string | undefined;
  const repoUrl = typeof repo === 'string' ? repo : repo?.url ?? null;

  return {
    name,
    version,
    license: extractLicense(data),
    description: (data.description as string) ?? '',
    maintainers,
    lastPublish,
    repository: repoUrl,
    deprecated: (data.deprecated as boolean | string) ?? false,
  };
}

function parsePackageMetadata(data: Record<string, unknown>, name: string): PackageMetadata {
  const time = data.time as Record<string, string> | undefined;
  const distTags = data['dist-tags'] as Record<string, string> | undefined;
  const latestVersion = distTags?.latest ?? '';
  const versions = data.versions as Record<string, unknown> | undefined;

  const maintainers = Array.isArray(data.maintainers)
    ? (data.maintainers as Array<{ name?: string }>).map(m => m.name ?? 'unknown')
    : [];

  const repo = data.repository as { url?: string } | string | undefined;
  const repoUrl = typeof repo === 'string' ? repo : repo?.url ?? null;

  // Check if latest version is deprecated
  const latestData = versions?.[latestVersion] as Record<string, unknown> | undefined;
  const deprecated = latestData?.deprecated ?? false;

  return {
    name,
    description: (data.description as string) ?? '',
    license: extractLicense(data),
    maintainers,
    versions: versions ? Object.keys(versions) : [],
    latestVersion,
    lastPublish: time?.[latestVersion] ?? time?.modified ?? '',
    repository: repoUrl,
    deprecated: deprecated as boolean | string,
    created: time?.created ?? '',
  };
}

function extractLicense(data: Record<string, unknown>): string | null {
  if (typeof data.license === 'string') return data.license;
  if (data.license && typeof data.license === 'object') {
    const lic = data.license as { type?: string; name?: string };
    return lic.type ?? lic.name ?? null;
  }
  // Check licenses array (legacy)
  if (Array.isArray(data.licenses)) {
    const types = (data.licenses as Array<{ type?: string }>)
      .map(l => l.type)
      .filter(Boolean);
    return types.length > 0 ? types.join(' OR ') : null;
  }
  return null;
}

function encodePackageName(name: string): string {
  // Handle scoped packages: @scope/name -> @scope%2Fname
  if (name.startsWith('@')) {
    return '@' + name.slice(1).replace('/', '%2F');
  }
  return encodeURIComponent(name);
}

async function fetchWithTimeout(url: string, timeout: number): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeout);
  try {
    const response = await fetch(url, {
      signal: controller.signal,
      headers: { Accept: 'application/json' },
    });
    return response;
  } finally {
    clearTimeout(timer);
  }
}

function chunkArray<T>(arr: T[], size: number): T[][] {
  const chunks: T[][] = [];
  for (let i = 0; i < arr.length; i += size) {
    chunks.push(arr.slice(i, i + size));
  }
  return chunks;
}
