import { describe, it, expect } from 'vitest';
import {
  calculateOverallScore,
  calculateLicenseScore,
  calculateSecurityScore,
  calculateHealthScore,
  calculateViolationScore,
  getRiskLevel,
  getRiskColor,
  scoreSummary,
} from '../../src/core/scorer';
import { LicenseReport, SecurityReport, HealthReport, PolicyViolation } from '../../src/types';

describe('Scorer', () => {
  describe('calculateLicenseScore', () => {
    it('should return 100 for all compliant', () => {
      const report: LicenseReport = { compliant: 10, nonCompliant: 0, unknown: 0, details: [] };
      expect(calculateLicenseScore(report)).toBe(100);
    });

    it('should return 100 for no dependencies', () => {
      const report: LicenseReport = { compliant: 0, nonCompliant: 0, unknown: 0, details: [] };
      expect(calculateLicenseScore(report)).toBe(100);
    });

    it('should penalize non-compliant', () => {
      const report: LicenseReport = { compliant: 5, nonCompliant: 5, unknown: 0, details: [] };
      const score = calculateLicenseScore(report);
      expect(score).toBeLessThan(100);
      expect(score).toBeGreaterThan(0);
    });

    it('should penalize unknown licenses', () => {
      const report: LicenseReport = { compliant: 8, nonCompliant: 0, unknown: 2, details: [] };
      const score = calculateLicenseScore(report);
      expect(score).toBeLessThan(100);
      expect(score).toBeGreaterThan(50);
    });

    it('should score 0 for all non-compliant', () => {
      const report: LicenseReport = { compliant: 0, nonCompliant: 10, unknown: 0, details: [] };
      expect(calculateLicenseScore(report)).toBe(0);
    });

    it('should handle mixed scenarios', () => {
      const report: LicenseReport = { compliant: 7, nonCompliant: 2, unknown: 1, details: [] };
      const score = calculateLicenseScore(report);
      expect(score).toBeGreaterThan(30);
      expect(score).toBeLessThan(80);
    });
  });

  describe('calculateSecurityScore', () => {
    it('should return 100 with no vulnerabilities', () => {
      const report: SecurityReport = { critical: 0, high: 0, moderate: 0, low: 0, info: 0, advisories: [] };
      expect(calculateSecurityScore(report)).toBe(100);
    });

    it('should heavily penalize critical vulnerabilities', () => {
      const report: SecurityReport = { critical: 1, high: 0, moderate: 0, low: 0, info: 0, advisories: [] };
      expect(calculateSecurityScore(report)).toBe(75);
    });

    it('should penalize high vulnerabilities', () => {
      const report: SecurityReport = { critical: 0, high: 1, moderate: 0, low: 0, info: 0, advisories: [] };
      expect(calculateSecurityScore(report)).toBe(85);
    });

    it('should penalize moderate vulnerabilities', () => {
      const report: SecurityReport = { critical: 0, high: 0, moderate: 1, low: 0, info: 0, advisories: [] };
      expect(calculateSecurityScore(report)).toBe(92);
    });

    it('should minimally penalize low/info', () => {
      const report: SecurityReport = { critical: 0, high: 0, moderate: 0, low: 1, info: 1, advisories: [] };
      expect(calculateSecurityScore(report)).toBe(96);
    });

    it('should accumulate penalties', () => {
      const report: SecurityReport = { critical: 2, high: 3, moderate: 5, low: 10, info: 5, advisories: [] };
      const score = calculateSecurityScore(report);
      expect(score).toBe(0); // many vulns
    });

    it('should floor at 0', () => {
      const report: SecurityReport = { critical: 10, high: 10, moderate: 10, low: 10, info: 10, advisories: [] };
      expect(calculateSecurityScore(report)).toBe(0);
    });

    it('should handle single critical making big impact', () => {
      const report: SecurityReport = { critical: 4, high: 0, moderate: 0, low: 0, info: 0, advisories: [] };
      expect(calculateSecurityScore(report)).toBe(0);
    });
  });

  describe('calculateHealthScore', () => {
    it('should return 100 for all healthy', () => {
      const report: HealthReport = { healthy: 10, atRisk: 0, abandoned: 0, unknown: 0, details: [] };
      expect(calculateHealthScore(report)).toBe(100);
    });

    it('should return 100 for empty', () => {
      const report: HealthReport = { healthy: 0, atRisk: 0, abandoned: 0, unknown: 0, details: [] };
      expect(calculateHealthScore(report)).toBe(100);
    });

    it('should score lower with at-risk packages', () => {
      const report: HealthReport = { healthy: 5, atRisk: 5, abandoned: 0, unknown: 0, details: [] };
      const score = calculateHealthScore(report);
      expect(score).toBe(75);
    });

    it('should score very low with abandoned packages', () => {
      const report: HealthReport = { healthy: 0, atRisk: 0, abandoned: 10, unknown: 0, details: [] };
      expect(calculateHealthScore(report)).toBe(10);
    });

    it('should handle unknown packages', () => {
      const report: HealthReport = { healthy: 5, atRisk: 0, abandoned: 0, unknown: 5, details: [] };
      const score = calculateHealthScore(report);
      expect(score).toBe(70);
    });

    it('should handle mixed health statuses', () => {
      const report: HealthReport = { healthy: 6, atRisk: 2, abandoned: 1, unknown: 1, details: [] };
      const score = calculateHealthScore(report);
      expect(score).toBeGreaterThan(60);
      expect(score).toBeLessThan(90);
    });
  });

  describe('calculateOverallScore', () => {
    it('should return 100 for perfect results', () => {
      const license: LicenseReport = { compliant: 10, nonCompliant: 0, unknown: 0, details: [] };
      const security: SecurityReport = { critical: 0, high: 0, moderate: 0, low: 0, info: 0, advisories: [] };
      const health: HealthReport = { healthy: 10, atRisk: 0, abandoned: 0, unknown: 0, details: [] };
      expect(calculateOverallScore(license, security, health)).toBe(100);
    });

    it('should weight security highest', () => {
      const license: LicenseReport = { compliant: 10, nonCompliant: 0, unknown: 0, details: [] };
      const security: SecurityReport = { critical: 4, high: 0, moderate: 0, low: 0, info: 0, advisories: [] };
      const health: HealthReport = { healthy: 10, atRisk: 0, abandoned: 0, unknown: 0, details: [] };
      const score = calculateOverallScore(license, security, health);
      expect(score).toBeLessThan(60); // security has 45% weight
    });

    it('should return 0 for worst case', () => {
      const license: LicenseReport = { compliant: 0, nonCompliant: 10, unknown: 0, details: [] };
      const security: SecurityReport = { critical: 10, high: 10, moderate: 10, low: 10, info: 10, advisories: [] };
      const health: HealthReport = { healthy: 0, atRisk: 0, abandoned: 10, unknown: 0, details: [] };
      const score = calculateOverallScore(license, security, health);
      expect(score).toBeLessThanOrEqual(5);
    });

    it('should handle mixed results', () => {
      const license: LicenseReport = { compliant: 8, nonCompliant: 1, unknown: 1, details: [] };
      const security: SecurityReport = { critical: 0, high: 0, moderate: 2, low: 3, info: 0, advisories: [] };
      const health: HealthReport = { healthy: 7, atRisk: 2, abandoned: 1, unknown: 0, details: [] };
      const score = calculateOverallScore(license, security, health);
      expect(score).toBeGreaterThan(50);
      expect(score).toBeLessThan(90);
    });
  });

  describe('calculateViolationScore', () => {
    it('should return 100 for no violations', () => {
      expect(calculateViolationScore([])).toBe(100);
    });

    it('should penalize based on severity', () => {
      const violations: PolicyViolation[] = [
        { type: 'security', package: 'a', version: '1.0.0', message: 'test', severity: 'critical' },
      ];
      expect(calculateViolationScore(violations)).toBe(75);
    });

    it('should accumulate penalties', () => {
      const violations: PolicyViolation[] = [
        { type: 'security', package: 'a', version: '1.0.0', message: 'test', severity: 'high' },
        { type: 'license', package: 'b', version: '1.0.0', message: 'test', severity: 'moderate' },
        { type: 'health', package: 'c', version: '1.0.0', message: 'test', severity: 'low' },
      ];
      const score = calculateViolationScore(violations);
      expect(score).toBe(74); // 100 - 15 - 8 - 3
    });

    it('should floor at 0', () => {
      const violations: PolicyViolation[] = Array(10).fill({
        type: 'security', package: 'a', version: '1.0.0', message: 'test', severity: 'critical',
      });
      expect(calculateViolationScore(violations)).toBe(0);
    });
  });

  describe('getRiskLevel', () => {
    it('should return healthy for score >= 80', () => {
      expect(getRiskLevel(100)).toBe('healthy');
      expect(getRiskLevel(80)).toBe('healthy');
    });

    it('should return low for score >= 60', () => {
      expect(getRiskLevel(79)).toBe('low');
      expect(getRiskLevel(60)).toBe('low');
    });

    it('should return moderate for score >= 40', () => {
      expect(getRiskLevel(59)).toBe('moderate');
      expect(getRiskLevel(40)).toBe('moderate');
    });

    it('should return high for score >= 20', () => {
      expect(getRiskLevel(39)).toBe('high');
      expect(getRiskLevel(20)).toBe('high');
    });

    it('should return critical for score < 20', () => {
      expect(getRiskLevel(19)).toBe('critical');
      expect(getRiskLevel(0)).toBe('critical');
    });
  });

  describe('getRiskColor', () => {
    it('should return ANSI color codes', () => {
      expect(getRiskColor('healthy')).toContain('\x1b[');
      expect(getRiskColor('critical')).toContain('\x1b[');
      expect(getRiskColor('unknown')).toContain('\x1b[');
    });
  });

  describe('scoreSummary', () => {
    it('should return formatted summary', () => {
      const summary = scoreSummary(85, 90, 80, 88);
      expect(summary).toContain('Overall Score: 85/100');
      expect(summary).toContain('License:  90/100');
      expect(summary).toContain('Security: 80/100');
      expect(summary).toContain('Health:   88/100');
    });

    it('should include risk level', () => {
      const summary = scoreSummary(85, 90, 80, 88);
      expect(summary).toContain('healthy');
    });
  });
});
