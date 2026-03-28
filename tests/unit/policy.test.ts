import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import * as fs from 'fs';
import * as path from 'path';
import {
  loadPolicy,
  severityMeetsThreshold,
  compareSeverity,
  severityToNumber,
  evaluateLicenseViolations,
  evaluateSecurityViolations,
  evaluateHealthViolations,
  shouldFail,
  generateDefaultPolicy,
  writeDefaultPolicy,
} from '../../src/core/policy';
import { LicenseDetail, Advisory, HealthDetail, PolicyConfig, Severity } from '../../src/types';

describe('Policy Engine', () => {
  describe('loadPolicy', () => {
    it('should return defaults when no config file exists', () => {
      const policy = loadPolicy('/nonexistent/path');
      expect(policy.failOn).toBe('high');
      expect(policy.minHealthScore).toBe(30);
    });

    it('should merge inline policy with defaults', () => {
      const policy = loadPolicy('/nonexistent/path', { failOn: 'critical' });
      expect(policy.failOn).toBe('critical');
      expect(policy.minHealthScore).toBe(30); // default preserved
    });
  });

  describe('severityMeetsThreshold', () => {
    it('should return true when severity >= threshold', () => {
      expect(severityMeetsThreshold('critical', 'high')).toBe(true);
      expect(severityMeetsThreshold('critical', 'critical')).toBe(true);
      expect(severityMeetsThreshold('high', 'moderate')).toBe(true);
    });

    it('should return false when severity < threshold', () => {
      expect(severityMeetsThreshold('low', 'high')).toBe(false);
      expect(severityMeetsThreshold('moderate', 'critical')).toBe(false);
      expect(severityMeetsThreshold('info', 'low')).toBe(false);
    });

    it('should handle equal severities', () => {
      expect(severityMeetsThreshold('high', 'high')).toBe(true);
      expect(severityMeetsThreshold('low', 'low')).toBe(true);
    });
  });

  describe('compareSeverity', () => {
    it('should compare severities correctly', () => {
      expect(compareSeverity('critical', 'high')).toBeGreaterThan(0);
      expect(compareSeverity('high', 'critical')).toBeLessThan(0);
      expect(compareSeverity('high', 'high')).toBe(0);
      expect(compareSeverity('low', 'moderate')).toBeLessThan(0);
    });
  });

  describe('severityToNumber', () => {
    it('should assign correct numeric values', () => {
      expect(severityToNumber('critical')).toBe(4);
      expect(severityToNumber('high')).toBe(3);
      expect(severityToNumber('moderate')).toBe(2);
      expect(severityToNumber('low')).toBe(1);
      expect(severityToNumber('info')).toBe(0);
    });

    it('should maintain ordering', () => {
      expect(severityToNumber('critical')).toBeGreaterThan(severityToNumber('high'));
      expect(severityToNumber('high')).toBeGreaterThan(severityToNumber('moderate'));
      expect(severityToNumber('moderate')).toBeGreaterThan(severityToNumber('low'));
      expect(severityToNumber('low')).toBeGreaterThan(severityToNumber('info'));
    });
  });

  describe('evaluateLicenseViolations', () => {
    const baseLicenseDetail: LicenseDetail = {
      package: 'test-pkg',
      version: '1.0.0',
      license: 'MIT',
      spdxValid: true,
      compatible: true,
      isDirect: true,
      path: ['root', 'test-pkg'],
    };

    it('should return no violations for compliant packages', () => {
      const details = [baseLicenseDetail];
      const violations = evaluateLicenseViolations(details, {});
      expect(violations).toHaveLength(0);
    });

    it('should flag denied licenses', () => {
      const details = [{
        ...baseLicenseDetail,
        license: 'GPL-3.0-only',
        compatible: false,
      }];
      const policy: PolicyConfig = { deniedLicenses: ['GPL-3.0-only'] };
      const violations = evaluateLicenseViolations(details, policy);
      expect(violations.length).toBeGreaterThan(0);
      expect(violations[0].type).toBe('license');
      expect(violations[0].severity).toBe('high');
    });

    it('should flag licenses not in allowed list', () => {
      const details = [{
        ...baseLicenseDetail,
        license: 'Apache-2.0',
      }];
      const policy: PolicyConfig = { allowedLicenses: ['MIT', 'ISC'] };
      const violations = evaluateLicenseViolations(details, policy);
      expect(violations.length).toBeGreaterThan(0);
      expect(violations[0].severity).toBe('moderate');
    });

    it('should flag incompatible licenses', () => {
      const details = [{
        ...baseLicenseDetail,
        license: 'GPL-3.0-only',
        compatible: false,
      }];
      const violations = evaluateLicenseViolations(details, {}, 'MIT');
      expect(violations.length).toBeGreaterThan(0);
      expect(violations[0].message).toContain('incompatible');
    });

    it('should flag unknown licenses', () => {
      const details = [{
        ...baseLicenseDetail,
        license: 'UNKNOWN',
        spdxValid: false,
        compatible: true,
      }];
      const violations = evaluateLicenseViolations(details, {});
      expect(violations.length).toBeGreaterThan(0);
      expect(violations[0].severity).toBe('low');
    });

    it('should skip ignored packages', () => {
      const details = [{
        ...baseLicenseDetail,
        license: 'GPL-3.0-only',
        compatible: false,
      }];
      const policy: PolicyConfig = { ignorePackages: ['test-pkg'] };
      const violations = evaluateLicenseViolations(details, policy, 'MIT');
      expect(violations).toHaveLength(0);
    });

    it('should handle multiple violations', () => {
      const details = [
        { ...baseLicenseDetail, package: 'a', license: 'GPL-3.0-only', compatible: false },
        { ...baseLicenseDetail, package: 'b', license: 'UNKNOWN', spdxValid: false },
        { ...baseLicenseDetail, package: 'c', license: 'MIT', compatible: true },
      ];
      const violations = evaluateLicenseViolations(details, {}, 'MIT');
      expect(violations.length).toBe(2); // GPL + UNKNOWN
    });
  });

  describe('evaluateSecurityViolations', () => {
    const baseAdvisory: Advisory = {
      id: 'GHSA-1234',
      package: 'test-pkg',
      version: '1.0.0',
      severity: 'high',
      title: 'Test vulnerability',
      url: 'https://example.com',
      fixAvailable: true,
      cwe: ['CWE-79'],
    };

    it('should create violations for all advisories', () => {
      const violations = evaluateSecurityViolations([baseAdvisory], {});
      expect(violations).toHaveLength(1);
      expect(violations[0].type).toBe('security');
      expect(violations[0].severity).toBe('high');
    });

    it('should skip ignored advisories', () => {
      const policy: PolicyConfig = { ignoreAdvisories: ['GHSA-1234'] };
      const violations = evaluateSecurityViolations([baseAdvisory], policy);
      expect(violations).toHaveLength(0);
    });

    it('should flag ignored advisories without justification', () => {
      const policy: PolicyConfig = {
        ignoreAdvisories: ['GHSA-1234'],
        requireJustification: true,
      };
      const violations = evaluateSecurityViolations([baseAdvisory], policy);
      expect(violations).toHaveLength(1);
      expect(violations[0].severity).toBe('low');
    });

    it('should not flag ignored advisories with justification', () => {
      const policy: PolicyConfig = {
        ignoreAdvisories: ['GHSA-1234'],
        requireJustification: true,
        justifications: { 'GHSA-1234': 'Not applicable in our context' },
      };
      const violations = evaluateSecurityViolations([baseAdvisory], policy);
      expect(violations).toHaveLength(0);
    });

    it('should skip ignored packages', () => {
      const policy: PolicyConfig = { ignorePackages: ['test-pkg'] };
      const violations = evaluateSecurityViolations([baseAdvisory], policy);
      expect(violations).toHaveLength(0);
    });

    it('should handle multiple advisories', () => {
      const advisories = [
        baseAdvisory,
        { ...baseAdvisory, id: 'GHSA-5678', severity: 'critical' as Severity },
        { ...baseAdvisory, id: 'GHSA-9012', severity: 'low' as Severity },
      ];
      const violations = evaluateSecurityViolations(advisories, {});
      expect(violations).toHaveLength(3);
    });
  });

  describe('evaluateHealthViolations', () => {
    const baseHealthDetail: HealthDetail = {
      package: 'test-pkg',
      version: '1.0.0',
      score: 80,
      status: 'healthy',
      lastPublish: '2024-01-01',
      daysSincePublish: 30,
      weeklyDownloads: 10000,
      maintainerCount: 3,
      hasRepository: true,
      deprecated: false,
      isDirect: true,
    };

    it('should return no violations for healthy packages', () => {
      const violations = evaluateHealthViolations([baseHealthDetail], {});
      expect(violations).toHaveLength(0);
    });

    it('should flag deprecated packages', () => {
      const details = [{ ...baseHealthDetail, deprecated: true }];
      const violations = evaluateHealthViolations(details, {});
      expect(violations).toHaveLength(1);
      expect(violations[0].severity).toBe('high');
      expect(violations[0].message).toContain('deprecated');
    });

    it('should flag low health score', () => {
      const details = [{ ...baseHealthDetail, score: 20, status: 'abandoned' as const }];
      const policy: PolicyConfig = { minHealthScore: 30 };
      const violations = evaluateHealthViolations(details, policy);
      expect(violations.length).toBeGreaterThan(0);
    });

    it('should not flag unknown status packages for low score', () => {
      const details = [{ ...baseHealthDetail, score: 0, status: 'unknown' as const }];
      const violations = evaluateHealthViolations(details, { minHealthScore: 30 });
      expect(violations).toHaveLength(0);
    });

    it('should skip ignored packages', () => {
      const details = [{ ...baseHealthDetail, deprecated: true }];
      const policy: PolicyConfig = { ignorePackages: ['test-pkg'] };
      const violations = evaluateHealthViolations(details, policy);
      expect(violations).toHaveLength(0);
    });

    it('should assign moderate severity for abandoned', () => {
      const details = [{ ...baseHealthDetail, score: 10, status: 'abandoned' as const }];
      const violations = evaluateHealthViolations(details, { minHealthScore: 30 });
      const healthViolation = violations.find(v => v.message.includes('Health score'));
      expect(healthViolation?.severity).toBe('moderate');
    });

    it('should assign low severity for at-risk', () => {
      const details = [{ ...baseHealthDetail, score: 25, status: 'at-risk' as const }];
      const violations = evaluateHealthViolations(details, { minHealthScore: 30 });
      const healthViolation = violations.find(v => v.message.includes('Health score'));
      expect(healthViolation?.severity).toBe('low');
    });
  });

  describe('shouldFail', () => {
    it('should return false for no violations', () => {
      expect(shouldFail([], { failOn: 'high' })).toBe(false);
    });

    it('should return true when violation meets threshold', () => {
      const violations = [
        { type: 'security' as const, package: 'a', version: '1.0.0', message: 'test', severity: 'high' as Severity },
      ];
      expect(shouldFail(violations, { failOn: 'high' })).toBe(true);
    });

    it('should return false when violation below threshold', () => {
      const violations = [
        { type: 'security' as const, package: 'a', version: '1.0.0', message: 'test', severity: 'low' as Severity },
      ];
      expect(shouldFail(violations, { failOn: 'high' })).toBe(false);
    });

    it('should default to high threshold', () => {
      const violations = [
        { type: 'security' as const, package: 'a', version: '1.0.0', message: 'test', severity: 'moderate' as Severity },
      ];
      expect(shouldFail(violations, {})).toBe(false);
    });

    it('should catch critical with any threshold', () => {
      const violations = [
        { type: 'security' as const, package: 'a', version: '1.0.0', message: 'test', severity: 'critical' as Severity },
      ];
      expect(shouldFail(violations, { failOn: 'low' })).toBe(true);
    });
  });

  describe('generateDefaultPolicy', () => {
    it('should include allowed licenses', () => {
      const policy = generateDefaultPolicy();
      expect(policy.allowedLicenses).toContain('MIT');
      expect(policy.allowedLicenses).toContain('Apache-2.0');
      expect(policy.allowedLicenses).toContain('ISC');
    });

    it('should include denied licenses', () => {
      const policy = generateDefaultPolicy();
      expect(policy.deniedLicenses).toContain('GPL-3.0-only');
      expect(policy.deniedLicenses).toContain('AGPL-3.0-only');
    });

    it('should set reasonable defaults', () => {
      const policy = generateDefaultPolicy();
      expect(policy.failOn).toBe('high');
      expect(policy.minHealthScore).toBe(30);
      expect(policy.requireJustification).toBe(true);
    });
  });
});
