import { describe, it, expect, vi, beforeEach } from 'vitest';
import { RegistryClient } from '../../src/utils/registry';
import { Cache } from '../../src/utils/cache';

// Mock global fetch
const mockFetch = vi.fn();
vi.stubGlobal('fetch', mockFetch);

function mockResponse(data: unknown, ok = true, status = 200) {
  return {
    ok,
    status,
    json: () => Promise.resolve(data),
  };
}

describe('RegistryClient', () => {
  let client: RegistryClient;
  let cache: Cache;

  beforeEach(() => {
    mockFetch.mockReset();
    cache = new Cache();
    client = new RegistryClient({ cache });
  });

  describe('getPackageInfo', () => {
    it('should fetch package info', async () => {
      mockFetch.mockResolvedValueOnce(mockResponse({
        name: 'lodash',
        version: '4.17.21',
        license: 'MIT',
        description: 'Lodash library',
        maintainers: [{ name: 'jdalton' }],
        time: { '4.17.21': '2024-01-01T00:00:00Z' },
        repository: { url: 'https://github.com/lodash/lodash' },
      }));

      const info = await client.getPackageInfo('lodash', '4.17.21');
      expect(info).not.toBeNull();
      expect(info!.name).toBe('lodash');
      expect(info!.license).toBe('MIT');
      expect(info!.maintainers).toContain('jdalton');
    });

    it('should return null for non-existent package', async () => {
      mockFetch.mockResolvedValueOnce(mockResponse({}, false, 404));
      const info = await client.getPackageInfo('nonexistent-pkg-xyz');
      expect(info).toBeNull();
    });

    it('should use cache', async () => {
      mockFetch.mockResolvedValueOnce(mockResponse({
        name: 'test',
        version: '1.0.0',
        license: 'MIT',
      }));

      await client.getPackageInfo('test', '1.0.0');
      await client.getPackageInfo('test', '1.0.0');

      expect(mockFetch).toHaveBeenCalledTimes(1);
    });

    it('should return null in offline mode', async () => {
      const offlineClient = new RegistryClient({ offline: true });
      const info = await offlineClient.getPackageInfo('lodash');
      expect(info).toBeNull();
      expect(mockFetch).not.toHaveBeenCalled();
    });

    it('should handle fetch errors', async () => {
      mockFetch.mockRejectedValueOnce(new Error('Network error'));
      const info = await client.getPackageInfo('lodash');
      expect(info).toBeNull();
    });

    it('should handle scoped packages', async () => {
      mockFetch.mockResolvedValueOnce(mockResponse({
        name: '@types/node',
        version: '20.0.0',
        license: 'MIT',
      }));

      await client.getPackageInfo('@types/node', '20.0.0');
      expect(mockFetch).toHaveBeenCalledWith(
        expect.stringContaining('@types%2Fnode'),
        expect.anything(),
      );
    });

    it('should extract legacy license format', async () => {
      mockFetch.mockResolvedValueOnce(mockResponse({
        name: 'old-pkg',
        version: '1.0.0',
        license: { type: 'MIT' },
      }));

      const info = await client.getPackageInfo('old-pkg');
      expect(info!.license).toBe('MIT');
    });

    it('should extract licenses array', async () => {
      mockFetch.mockResolvedValueOnce(mockResponse({
        name: 'old-pkg',
        version: '1.0.0',
        licenses: [{ type: 'MIT' }, { type: 'Apache-2.0' }],
      }));

      const info = await client.getPackageInfo('old-pkg');
      expect(info!.license).toBe('MIT OR Apache-2.0');
    });

    it('should detect deprecated packages', async () => {
      mockFetch.mockResolvedValueOnce(mockResponse({
        name: 'old-pkg',
        version: '1.0.0',
        deprecated: 'Use new-pkg instead',
      }));

      const info = await client.getPackageInfo('old-pkg');
      expect(info!.deprecated).toBe('Use new-pkg instead');
    });

    it('should handle missing maintainers', async () => {
      mockFetch.mockResolvedValueOnce(mockResponse({
        name: 'pkg',
        version: '1.0.0',
      }));

      const info = await client.getPackageInfo('pkg');
      expect(info!.maintainers).toEqual([]);
    });

    it('should fetch latest when no version specified', async () => {
      mockFetch.mockResolvedValueOnce(mockResponse({
        name: 'pkg',
        version: '2.0.0',
      }));

      await client.getPackageInfo('pkg');
      expect(mockFetch).toHaveBeenCalledWith(
        expect.stringContaining('/pkg/latest'),
        expect.anything(),
      );
    });
  });

  describe('getDownloads', () => {
    it('should fetch download count', async () => {
      mockFetch.mockResolvedValueOnce(mockResponse({ downloads: 5000000 }));
      const downloads = await client.getDownloads('lodash');
      expect(downloads).toBe(5000000);
    });

    it('should return null in offline mode', async () => {
      const offlineClient = new RegistryClient({ offline: true });
      const downloads = await offlineClient.getDownloads('lodash');
      expect(downloads).toBeNull();
    });

    it('should cache download counts', async () => {
      mockFetch.mockResolvedValueOnce(mockResponse({ downloads: 5000000 }));
      await client.getDownloads('lodash');
      await client.getDownloads('lodash');
      expect(mockFetch).toHaveBeenCalledTimes(1);
    });

    it('should return null on error', async () => {
      mockFetch.mockRejectedValueOnce(new Error('Network error'));
      const downloads = await client.getDownloads('lodash');
      expect(downloads).toBeNull();
    });

    it('should return null for missing download data', async () => {
      mockFetch.mockResolvedValueOnce(mockResponse({}));
      const downloads = await client.getDownloads('nonexistent');
      expect(downloads).toBeNull();
    });
  });

  describe('getPackageMetadata', () => {
    it('should fetch full metadata', async () => {
      mockFetch.mockResolvedValueOnce(mockResponse({
        name: 'lodash',
        description: 'Utility library',
        maintainers: [{ name: 'jdalton' }],
        'dist-tags': { latest: '4.17.21' },
        versions: {
          '4.17.20': {},
          '4.17.21': {},
        },
        time: {
          created: '2012-01-01T00:00:00Z',
          '4.17.21': '2024-01-01T00:00:00Z',
        },
        repository: { url: 'https://github.com/lodash/lodash' },
      }));

      const meta = await client.getPackageMetadata('lodash');
      expect(meta).not.toBeNull();
      expect(meta!.name).toBe('lodash');
      expect(meta!.latestVersion).toBe('4.17.21');
      expect(meta!.versions).toHaveLength(2);
    });

    it('should return null in offline mode', async () => {
      const offlineClient = new RegistryClient({ offline: true });
      const meta = await offlineClient.getPackageMetadata('lodash');
      expect(meta).toBeNull();
    });

    it('should return null on error', async () => {
      mockFetch.mockResolvedValueOnce(mockResponse({}, false, 404));
      const meta = await client.getPackageMetadata('nonexistent');
      expect(meta).toBeNull();
    });
  });

  describe('batchGetPackageInfo', () => {
    it('should fetch multiple packages', async () => {
      mockFetch
        .mockResolvedValueOnce(mockResponse({ name: 'a', version: '1.0.0' }))
        .mockResolvedValueOnce(mockResponse({ name: 'b', version: '2.0.0' }));

      const results = await client.batchGetPackageInfo([
        { name: 'a', version: '1.0.0' },
        { name: 'b', version: '2.0.0' },
      ]);

      expect(results.size).toBe(2);
    });

    it('should handle partial failures', async () => {
      mockFetch
        .mockResolvedValueOnce(mockResponse({ name: 'a', version: '1.0.0' }))
        .mockResolvedValueOnce(mockResponse({}, false, 404));

      const results = await client.batchGetPackageInfo([
        { name: 'a', version: '1.0.0' },
        { name: 'nonexistent', version: '1.0.0' },
      ]);

      expect(results.get('a@1.0.0')).not.toBeNull();
      expect(results.get('nonexistent@1.0.0')).toBeNull();
    });

    it('should respect concurrency', async () => {
      const packages = Array.from({ length: 10 }, (_, i) => ({
        name: `pkg-${i}`,
        version: '1.0.0',
      }));

      for (let i = 0; i < 10; i++) {
        mockFetch.mockResolvedValueOnce(mockResponse({ name: `pkg-${i}`, version: '1.0.0' }));
      }

      const results = await client.batchGetPackageInfo(packages, 3);
      expect(results.size).toBe(10);
    });
  });
});
