import { describe, it, expect } from 'vitest';
import {
  parseNpmAuditOutput,
  parseNpmAuditData,
  createSecurityReport,
  filterBySeverity,
  getFixableAdvisories,
  groupByPackage,
} from '../../src/analyzers/security';
import { Advisory, Severity } from '../../src/types';

describe('Security Analyzer', () => {
  describe('parseNpmAuditOutput', () => {
    it('should parse valid npm audit v2 JSON', () => {
      const json = JSON.stringify({
        vulnerabilities: {
          'lodash': {
            severity: 'high',
            range: '<4.17.21',
            via: [{
              source: 1234,
              title: 'Prototype Pollution',
              url: 'https://github.com/advisories/GHSA-1234',
              severity: 'high',
              cwe: ['CWE-1321'],
              cvss: { score: 7.5 },
            }],
            fixAvailable: true,
          },
        },
      });

      const advisories = parseNpmAuditOutput(json);
      expect(advisories).toHaveLength(1);
      expect(advisories[0].package).toBe('lodash');
      expect(advisories[0].severity).toBe('high');
      expect(advisories[0].title).toBe('Prototype Pollution');
      expect(advisories[0].fixAvailable).toBe(true);
      expect(advisories[0].cwe).toContain('CWE-1321');
    });

    it('should handle npm audit v1 JSON', () => {
      const json = JSON.stringify({
        advisories: {
          '1234': {
            module_name: 'minimist',
            title: 'Prototype Pollution',
            severity: 'low',
            vulnerable_versions: '<0.2.1',
            patched_versions: '>=0.2.1',
            url: 'https://npmjs.com/advisories/1234',
            cwe: 'CWE-1321',
          },
        },
      });

      const advisories = parseNpmAuditOutput(json);
      expect(advisories).toHaveLength(1);
      expect(advisories[0].package).toBe('minimist');
      expect(advisories[0].severity).toBe('low');
      expect(advisories[0].fixAvailable).toBe(true);
      expect(advisories[0].fixVersion).toBe('>=0.2.1');
    });

    it('should return empty array for invalid JSON', () => {
      expect(parseNpmAuditOutput('not json')).toEqual([]);
      expect(parseNpmAuditOutput('')).toEqual([]);
    });

    it('should return empty array for empty audit', () => {
      const json = JSON.stringify({ vulnerabilities: {} });
      expect(parseNpmAuditOutput(json)).toEqual([]);
    });

    it('should handle string via entries (indirect references)', () => {
      const json = JSON.stringify({
        vulnerabilities: {
          'express': {
            severity: 'moderate',
            via: ['qs'],
            fixAvailable: false,
          },
        },
      });

      const advisories = parseNpmAuditOutput(json);
      expect(advisories).toHaveLength(0); // String via entries are skipped
    });

    it('should handle multiple vulnerabilities', () => {
      const json = JSON.stringify({
        vulnerabilities: {
          'lodash': {
            severity: 'high',
            via: [{
              source: 1,
              title: 'Vuln 1',
              severity: 'high',
            }],
            fixAvailable: true,
          },
          'minimist': {
            severity: 'critical',
            via: [{
              source: 2,
              title: 'Vuln 2',
              severity: 'critical',
            }],
            fixAvailable: false,
          },
        },
      });

      const advisories = parseNpmAuditOutput(json);
      expect(advisories).toHaveLength(2);
    });

    it('should normalize severity values', () => {
      const data = {
        vulnerabilities: {
          'pkg': {
            severity: 'medium',
            via: [{ source: 1, title: 'test', severity: 'medium' }],
            fixAvailable: false,
          },
        },
      };
      const advisories = parseNpmAuditData(data);
      expect(advisories[0].severity).toBe('moderate');
    });

    it('should handle missing fields gracefully', () => {
      const data = {
        vulnerabilities: {
          'pkg': {
            via: [{ source: 1, title: 'test' }],
          },
        },
      };
      const advisories = parseNpmAuditData(data);
      expect(advisories).toHaveLength(1);
      expect(advisories[0].severity).toBe('info'); // default
    });

    it('should extract fix version from object fixAvailable', () => {
      const data = {
        vulnerabilities: {
          'pkg': {
            via: [{ source: 1, title: 'test', severity: 'high' }],
            fixAvailable: { version: '2.0.0' },
          },
        },
      };
      const advisories = parseNpmAuditData(data);
      expect(advisories[0].fixAvailable).toBe(true);
      expect(advisories[0].fixVersion).toBe('2.0.0');
    });
  });

  describe('createSecurityReport', () => {
    it('should count by severity', () => {
      const advisories: Advisory[] = [
        makeAdvisory('critical'),
        makeAdvisory('critical'),
        makeAdvisory('high'),
        makeAdvisory('moderate'),
        makeAdvisory('low'),
        makeAdvisory('info'),
      ];

      const report = createSecurityReport(advisories);
      expect(report.critical).toBe(2);
      expect(report.high).toBe(1);
      expect(report.moderate).toBe(1);
      expect(report.low).toBe(1);
      expect(report.info).toBe(1);
    });

    it('should return zeros for empty', () => {
      const report = createSecurityReport([]);
      expect(report.critical).toBe(0);
      expect(report.high).toBe(0);
      expect(report.moderate).toBe(0);
      expect(report.low).toBe(0);
      expect(report.info).toBe(0);
      expect(report.advisories).toHaveLength(0);
    });
  });

  describe('filterBySeverity', () => {
    const advisories: Advisory[] = [
      makeAdvisory('critical', 'pkg-a'),
      makeAdvisory('high', 'pkg-b'),
      makeAdvisory('moderate', 'pkg-c'),
      makeAdvisory('low', 'pkg-d'),
      makeAdvisory('info', 'pkg-e'),
    ];

    it('should filter critical only', () => {
      const result = filterBySeverity(advisories, 'critical');
      expect(result).toHaveLength(1);
      expect(result[0].package).toBe('pkg-a');
    });

    it('should filter high and above', () => {
      const result = filterBySeverity(advisories, 'high');
      expect(result).toHaveLength(2);
    });

    it('should filter moderate and above', () => {
      const result = filterBySeverity(advisories, 'moderate');
      expect(result).toHaveLength(3);
    });

    it('should include all with info filter', () => {
      const result = filterBySeverity(advisories, 'info');
      expect(result).toHaveLength(5);
    });
  });

  describe('getFixableAdvisories', () => {
    it('should return only fixable advisories', () => {
      const advisories: Advisory[] = [
        { ...makeAdvisory('high', 'a'), fixAvailable: true, fixVersion: '2.0.0' },
        { ...makeAdvisory('high', 'b'), fixAvailable: false },
        { ...makeAdvisory('high', 'c'), fixAvailable: true, fixVersion: '3.0.0' },
      ];

      const result = getFixableAdvisories(advisories);
      expect(result).toHaveLength(2);
    });

    it('should return empty for no fixable', () => {
      const advisories: Advisory[] = [
        { ...makeAdvisory('high'), fixAvailable: false },
      ];
      expect(getFixableAdvisories(advisories)).toHaveLength(0);
    });
  });

  describe('groupByPackage', () => {
    it('should group advisories by package name', () => {
      const advisories: Advisory[] = [
        makeAdvisory('high', 'lodash'),
        makeAdvisory('critical', 'lodash'),
        makeAdvisory('moderate', 'express'),
      ];

      const groups = groupByPackage(advisories);
      expect(groups.get('lodash')).toHaveLength(2);
      expect(groups.get('express')).toHaveLength(1);
    });

    it('should handle empty advisories', () => {
      const groups = groupByPackage([]);
      expect(groups.size).toBe(0);
    });
  });
});

// Helper to create test advisories
function makeAdvisory(severity: Severity, pkg: string = 'test-pkg'): Advisory {
  return {
    id: `GHSA-${Math.random().toString(36).slice(2, 6)}`,
    package: pkg,
    version: '1.0.0',
    severity,
    title: `Test ${severity} vulnerability`,
    url: 'https://example.com',
    fixAvailable: false,
    cwe: [],
  };
}
