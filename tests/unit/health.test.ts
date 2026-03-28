import { describe, it, expect } from 'vitest';
import {
  calculateHealthScore,
  getHealthStatus,
  createHealthReport,
  getMostAtRisk,
  getDeprecated,
  getSingleMaintainer,
} from '../../src/analyzers/health';
import { HealthDetail, HealthStatus } from '../../src/types';

describe('Health Analyzer', () => {
  describe('calculateHealthScore', () => {
    it('should return 5 for deprecated packages', () => {
      const score = calculateHealthScore({
        daysSincePublish: 10,
        weeklyDownloads: 1000000,
        maintainerCount: 5,
        hasRepository: true,
        deprecated: true,
        staleThreshold: 365,
      });
      expect(score).toBe(5);
    });

    it('should give full freshness for recent publish (<30 days)', () => {
      const score = calculateHealthScore({
        daysSincePublish: 15,
        weeklyDownloads: 1000000,
        maintainerCount: 3,
        hasRepository: true,
        deprecated: false,
        staleThreshold: 365,
      });
      expect(score).toBeGreaterThanOrEqual(95);
    });

    it('should reduce freshness for 30-90 day old packages', () => {
      const fresh = calculateHealthScore({
        daysSincePublish: 15,
        weeklyDownloads: 1000000,
        maintainerCount: 3,
        hasRepository: true,
        deprecated: false,
        staleThreshold: 365,
      });
      const older = calculateHealthScore({
        daysSincePublish: 60,
        weeklyDownloads: 1000000,
        maintainerCount: 3,
        hasRepository: true,
        deprecated: false,
        staleThreshold: 365,
      });
      expect(older).toBeLessThan(fresh);
    });

    it('should reduce freshness for 90-180 day old packages', () => {
      const score = calculateHealthScore({
        daysSincePublish: 120,
        weeklyDownloads: 1000000,
        maintainerCount: 3,
        hasRepository: true,
        deprecated: false,
        staleThreshold: 365,
      });
      expect(score).toBeLessThan(100);
      expect(score).toBeGreaterThan(60);
    });

    it('should heavily reduce freshness for stale packages', () => {
      const score = calculateHealthScore({
        daysSincePublish: 500,
        weeklyDownloads: 1000000,
        maintainerCount: 3,
        hasRepository: true,
        deprecated: false,
        staleThreshold: 365,
      });
      expect(score).toBeLessThan(90);
    });

    it('should give full popularity for 1M+ downloads', () => {
      const score = calculateHealthScore({
        daysSincePublish: 15,
        weeklyDownloads: 2000000,
        maintainerCount: 3,
        hasRepository: true,
        deprecated: false,
        staleThreshold: 365,
      });
      expect(score).toBe(100);
    });

    it('should scale popularity by download tiers', () => {
      const high = calculateHealthScore({
        daysSincePublish: 15,
        weeklyDownloads: 500000,
        maintainerCount: 3,
        hasRepository: true,
        deprecated: false,
        staleThreshold: 365,
      });
      const low = calculateHealthScore({
        daysSincePublish: 15,
        weeklyDownloads: 50,
        maintainerCount: 3,
        hasRepository: true,
        deprecated: false,
        staleThreshold: 365,
      });
      expect(high).toBeGreaterThan(low);
    });

    it('should penalize single maintainer', () => {
      const multi = calculateHealthScore({
        daysSincePublish: 15,
        weeklyDownloads: 1000000,
        maintainerCount: 3,
        hasRepository: true,
        deprecated: false,
        staleThreshold: 365,
      });
      const single = calculateHealthScore({
        daysSincePublish: 15,
        weeklyDownloads: 1000000,
        maintainerCount: 1,
        hasRepository: true,
        deprecated: false,
        staleThreshold: 365,
      });
      expect(single).toBeLessThan(multi);
    });

    it('should penalize missing repository', () => {
      const withRepo = calculateHealthScore({
        daysSincePublish: 15,
        weeklyDownloads: 1000000,
        maintainerCount: 3,
        hasRepository: true,
        deprecated: false,
        staleThreshold: 365,
      });
      const withoutRepo = calculateHealthScore({
        daysSincePublish: 15,
        weeklyDownloads: 1000000,
        maintainerCount: 3,
        hasRepository: false,
        deprecated: false,
        staleThreshold: 365,
      });
      expect(withoutRepo).toBeLessThan(withRepo);
    });

    it('should handle null downloads', () => {
      const score = calculateHealthScore({
        daysSincePublish: 15,
        weeklyDownloads: null,
        maintainerCount: 3,
        hasRepository: true,
        deprecated: false,
        staleThreshold: 365,
      });
      expect(score).toBeLessThan(100);
      expect(score).toBeGreaterThan(0);
    });

    it('should handle null daysSincePublish', () => {
      const score = calculateHealthScore({
        daysSincePublish: null,
        weeklyDownloads: 1000000,
        maintainerCount: 3,
        hasRepository: true,
        deprecated: false,
        staleThreshold: 365,
      });
      expect(score).toBeLessThan(100);
    });

    it('should handle zero maintainers', () => {
      const score = calculateHealthScore({
        daysSincePublish: 15,
        weeklyDownloads: 1000000,
        maintainerCount: 0,
        hasRepository: true,
        deprecated: false,
        staleThreshold: 365,
      });
      expect(score).toBeLessThan(100);
    });

    it('should cap at 100', () => {
      const score = calculateHealthScore({
        daysSincePublish: 1,
        weeklyDownloads: 100000000,
        maintainerCount: 100,
        hasRepository: true,
        deprecated: false,
        staleThreshold: 365,
      });
      expect(score).toBeLessThanOrEqual(100);
    });

    it('should floor at 0', () => {
      const score = calculateHealthScore({
        daysSincePublish: null,
        weeklyDownloads: null,
        maintainerCount: 0,
        hasRepository: false,
        deprecated: false,
        staleThreshold: 365,
      });
      expect(score).toBeGreaterThanOrEqual(0);
    });

    it('should handle two maintainers', () => {
      const two = calculateHealthScore({
        daysSincePublish: 15,
        weeklyDownloads: 1000000,
        maintainerCount: 2,
        hasRepository: true,
        deprecated: false,
        staleThreshold: 365,
      });
      const three = calculateHealthScore({
        daysSincePublish: 15,
        weeklyDownloads: 1000000,
        maintainerCount: 3,
        hasRepository: true,
        deprecated: false,
        staleThreshold: 365,
      });
      expect(two).toBeLessThan(three);
      expect(two).toBeGreaterThan(80);
    });

    it('should use custom stale threshold', () => {
      const shortThreshold = calculateHealthScore({
        daysSincePublish: 100,
        weeklyDownloads: 1000000,
        maintainerCount: 3,
        hasRepository: true,
        deprecated: false,
        staleThreshold: 90, // 90 days = stale
      });
      const longThreshold = calculateHealthScore({
        daysSincePublish: 100,
        weeklyDownloads: 1000000,
        maintainerCount: 3,
        hasRepository: true,
        deprecated: false,
        staleThreshold: 365,
      });
      expect(shortThreshold).toBeLessThanOrEqual(longThreshold);
    });
  });

  describe('getHealthStatus', () => {
    it('should return abandoned for deprecated', () => {
      expect(getHealthStatus(80, true)).toBe('abandoned');
    });

    it('should return healthy for score >= 50', () => {
      expect(getHealthStatus(50, false)).toBe('healthy');
      expect(getHealthStatus(100, false)).toBe('healthy');
    });

    it('should return at-risk for score 30-49', () => {
      expect(getHealthStatus(30, false)).toBe('at-risk');
      expect(getHealthStatus(49, false)).toBe('at-risk');
    });

    it('should return abandoned for score 1-29', () => {
      expect(getHealthStatus(1, false)).toBe('abandoned');
      expect(getHealthStatus(29, false)).toBe('abandoned');
    });

    it('should return unknown for score 0', () => {
      expect(getHealthStatus(0, false)).toBe('unknown');
    });
  });

  describe('createHealthReport', () => {
    it('should count statuses correctly', () => {
      const details: HealthDetail[] = [
        makeHealthDetail('healthy', 80),
        makeHealthDetail('healthy', 90),
        makeHealthDetail('at-risk', 40),
        makeHealthDetail('abandoned', 10),
        makeHealthDetail('unknown', 0),
      ];

      const report = createHealthReport(details);
      expect(report.healthy).toBe(2);
      expect(report.atRisk).toBe(1);
      expect(report.abandoned).toBe(1);
      expect(report.unknown).toBe(1);
    });

    it('should handle empty details', () => {
      const report = createHealthReport([]);
      expect(report.healthy).toBe(0);
      expect(report.atRisk).toBe(0);
      expect(report.abandoned).toBe(0);
      expect(report.unknown).toBe(0);
    });
  });

  describe('getMostAtRisk', () => {
    it('should return lowest scoring packages', () => {
      const details: HealthDetail[] = [
        makeHealthDetail('healthy', 90, 'pkg-a'),
        makeHealthDetail('at-risk', 35, 'pkg-b'),
        makeHealthDetail('abandoned', 10, 'pkg-c'),
        makeHealthDetail('healthy', 70, 'pkg-d'),
      ];
      const report = createHealthReport(details);

      const atRisk = getMostAtRisk(report, 2);
      expect(atRisk).toHaveLength(2);
      expect(atRisk[0].package).toBe('pkg-c');
      expect(atRisk[1].package).toBe('pkg-b');
    });

    it('should exclude unknown packages', () => {
      const details: HealthDetail[] = [
        makeHealthDetail('unknown', 0, 'pkg-a'),
        makeHealthDetail('healthy', 90, 'pkg-b'),
      ];
      const report = createHealthReport(details);

      const atRisk = getMostAtRisk(report);
      expect(atRisk).toHaveLength(1);
    });

    it('should respect limit', () => {
      const details = Array.from({ length: 20 }, (_, i) =>
        makeHealthDetail('at-risk', 30 + i, `pkg-${i}`)
      );
      const report = createHealthReport(details);
      expect(getMostAtRisk(report, 5)).toHaveLength(5);
    });
  });

  describe('getDeprecated', () => {
    it('should return deprecated packages', () => {
      const details: HealthDetail[] = [
        { ...makeHealthDetail('abandoned', 5, 'pkg-a'), deprecated: true },
        makeHealthDetail('healthy', 90, 'pkg-b'),
        { ...makeHealthDetail('abandoned', 5, 'pkg-c'), deprecated: true },
      ];
      const report = createHealthReport(details);

      const deprecated = getDeprecated(report);
      expect(deprecated).toHaveLength(2);
    });
  });

  describe('getSingleMaintainer', () => {
    it('should return direct deps with single maintainer', () => {
      const details: HealthDetail[] = [
        { ...makeHealthDetail('healthy', 80, 'pkg-a'), maintainerCount: 1, isDirect: true },
        { ...makeHealthDetail('healthy', 80, 'pkg-b'), maintainerCount: 3, isDirect: true },
        { ...makeHealthDetail('healthy', 80, 'pkg-c'), maintainerCount: 1, isDirect: false },
      ];
      const report = createHealthReport(details);

      const single = getSingleMaintainer(report);
      expect(single).toHaveLength(1);
      expect(single[0].package).toBe('pkg-a');
    });
  });
});

function makeHealthDetail(status: HealthStatus, score: number, name: string = 'test-pkg'): HealthDetail {
  return {
    package: name,
    version: '1.0.0',
    score,
    status,
    lastPublish: '2024-01-01',
    daysSincePublish: 30,
    weeklyDownloads: 10000,
    maintainerCount: 3,
    hasRepository: true,
    deprecated: false,
    isDirect: true,
  };
}
