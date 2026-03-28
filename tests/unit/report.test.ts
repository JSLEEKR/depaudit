import { describe, it, expect } from 'vitest';
import {
  generateReport,
  generateTextReport,
  generateJsonReport,
  generateSarifReport,
  generateSummaryLine,
} from '../../src/core/report';
import { AuditResult, Severity } from '../../src/types';

function makeAuditResult(overrides: Partial<AuditResult> = {}): AuditResult {
  return {
    score: 85,
    totalDependencies: 50,
    directDependencies: 10,
    transitiveDependencies: 40,
    license: {
      compliant: 45,
      nonCompliant: 3,
      unknown: 2,
      details: [
        { package: 'bad-pkg', version: '1.0.0', license: 'GPL-3.0-only', spdxValid: true, compatible: false, isDirect: true, path: ['root', 'bad-pkg'] },
      ],
    },
    security: {
      critical: 0,
      high: 1,
      moderate: 2,
      low: 3,
      info: 0,
      advisories: [
        {
          id: 'GHSA-1234',
          package: 'vuln-pkg',
          version: '1.0.0',
          severity: 'high',
          title: 'Prototype Pollution',
          url: 'https://example.com',
          fixAvailable: true,
          fixVersion: '2.0.0',
          cwe: ['CWE-1321'],
        },
      ],
    },
    health: {
      healthy: 40,
      atRisk: 5,
      abandoned: 3,
      unknown: 2,
      details: [
        {
          package: 'old-pkg', version: '1.0.0', score: 15, status: 'abandoned',
          lastPublish: '2022-01-01', daysSincePublish: 800, weeklyDownloads: 10,
          maintainerCount: 1, hasRepository: false, deprecated: false, isDirect: true,
        },
      ],
    },
    violations: [
      { type: 'license', package: 'bad-pkg', version: '1.0.0', message: 'GPL in MIT project', severity: 'high' },
      { type: 'security', package: 'vuln-pkg', version: '1.0.0', message: 'Prototype Pollution', severity: 'high' },
      { type: 'health', package: 'old-pkg', version: '1.0.0', message: 'Health score below threshold', severity: 'moderate' },
    ],
    timestamp: '2024-01-15T10:30:00Z',
    duration: 1500,
    ...overrides,
  };
}

describe('Report Generator', () => {
  describe('generateReport', () => {
    it('should delegate to text format by default', () => {
      const result = makeAuditResult();
      const output = generateReport(result, 'text');
      expect(output).toContain('depaudit');
      expect(output).toContain('Overall Score');
    });

    it('should generate JSON format', () => {
      const result = makeAuditResult();
      const output = generateReport(result, 'json');
      const parsed = JSON.parse(output);
      expect(parsed.score).toBe(85);
    });

    it('should generate SARIF format', () => {
      const result = makeAuditResult();
      const output = generateReport(result, 'sarif');
      const parsed = JSON.parse(output);
      expect(parsed.$schema).toContain('sarif');
      expect(parsed.version).toBe('2.1.0');
    });
  });

  describe('generateTextReport', () => {
    it('should include overall score', () => {
      const output = generateTextReport(makeAuditResult());
      expect(output).toContain('85/100');
    });

    it('should include dependency counts', () => {
      const output = generateTextReport(makeAuditResult());
      expect(output).toContain('50 total');
      expect(output).toContain('10 direct');
      expect(output).toContain('40 transitive');
    });

    it('should include license section', () => {
      const output = generateTextReport(makeAuditResult());
      expect(output).toContain('License Compliance');
      expect(output).toContain('45');
      expect(output).toContain('bad-pkg');
    });

    it('should include security section', () => {
      const output = generateTextReport(makeAuditResult());
      expect(output).toContain('Security Vulnerabilities');
      expect(output).toContain('vuln-pkg');
      expect(output).toContain('Prototype Pollution');
    });

    it('should include health section', () => {
      const output = generateTextReport(makeAuditResult());
      expect(output).toContain('Package Health');
      expect(output).toContain('old-pkg');
    });

    it('should include violations section', () => {
      const output = generateTextReport(makeAuditResult());
      expect(output).toContain('Policy Violations');
      expect(output).toContain('3');
    });

    it('should show no vulnerabilities message when clean', () => {
      const result = makeAuditResult({
        security: { critical: 0, high: 0, moderate: 0, low: 0, info: 0, advisories: [] },
      });
      const output = generateTextReport(result);
      expect(output).toContain('No vulnerabilities found');
    });

    it('should include duration', () => {
      const output = generateTextReport(makeAuditResult());
      expect(output).toContain('1500ms');
    });

    it('should include timestamp', () => {
      const output = generateTextReport(makeAuditResult());
      expect(output).toContain('2024-01-15');
    });

    it('should handle empty violations', () => {
      const result = makeAuditResult({ violations: [] });
      const output = generateTextReport(result);
      expect(output).not.toContain('Policy Violations');
    });

    it('should truncate long lists with ellipsis', () => {
      const manyAdvisories = Array.from({ length: 15 }, (_, i) => ({
        id: `GHSA-${i}`,
        package: `pkg-${i}`,
        version: '1.0.0',
        severity: 'high' as Severity,
        title: `Vuln ${i}`,
        url: '',
        fixAvailable: false,
        cwe: [],
      }));
      const result = makeAuditResult({
        security: { critical: 0, high: 15, moderate: 0, low: 0, info: 0, advisories: manyAdvisories },
      });
      const output = generateTextReport(result);
      expect(output).toContain('... and');
    });
  });

  describe('generateJsonReport', () => {
    it('should produce valid JSON', () => {
      const result = makeAuditResult();
      const output = generateJsonReport(result);
      const parsed = JSON.parse(output);
      expect(parsed).toBeDefined();
    });

    it('should include all fields', () => {
      const result = makeAuditResult();
      const parsed = JSON.parse(generateJsonReport(result));
      expect(parsed.score).toBeDefined();
      expect(parsed.license).toBeDefined();
      expect(parsed.security).toBeDefined();
      expect(parsed.health).toBeDefined();
      expect(parsed.violations).toBeDefined();
    });

    it('should be pretty-printed', () => {
      const output = generateJsonReport(makeAuditResult());
      expect(output).toContain('\n');
      expect(output).toContain('  ');
    });
  });

  describe('generateSarifReport', () => {
    it('should produce valid SARIF structure', () => {
      const result = makeAuditResult();
      const parsed = JSON.parse(generateSarifReport(result));
      expect(parsed.$schema).toContain('sarif');
      expect(parsed.version).toBe('2.1.0');
      expect(parsed.runs).toHaveLength(1);
    });

    it('should include tool info', () => {
      const result = makeAuditResult();
      const parsed = JSON.parse(generateSarifReport(result));
      expect(parsed.runs[0].tool.driver.name).toBe('depaudit');
    });

    it('should map violations to results', () => {
      const result = makeAuditResult();
      const parsed = JSON.parse(generateSarifReport(result));
      expect(parsed.runs[0].results.length).toBe(result.violations.length);
    });

    it('should map severity to SARIF levels', () => {
      const result = makeAuditResult();
      const parsed = JSON.parse(generateSarifReport(result));
      const levels = parsed.runs[0].results.map((r: { level: string }) => r.level);
      expect(levels).toContain('error'); // high severity
      expect(levels).toContain('warning'); // moderate severity
    });

    it('should handle empty violations', () => {
      const result = makeAuditResult({ violations: [] });
      const parsed = JSON.parse(generateSarifReport(result));
      expect(parsed.runs[0].results).toHaveLength(0);
    });

    it('should include rule ids', () => {
      const result = makeAuditResult();
      const parsed = JSON.parse(generateSarifReport(result));
      const ruleIds = parsed.runs[0].results.map((r: { ruleId: string }) => r.ruleId);
      expect(ruleIds).toContain('depaudit/license');
      expect(ruleIds).toContain('depaudit/security');
    });

    it('should include file location', () => {
      const result = makeAuditResult();
      const parsed = JSON.parse(generateSarifReport(result));
      const loc = parsed.runs[0].results[0].locations[0].physicalLocation.artifactLocation.uri;
      expect(loc).toBe('package.json');
    });
  });

  describe('generateSummaryLine', () => {
    it('should include score', () => {
      const result = makeAuditResult();
      const summary = generateSummaryLine(result);
      expect(summary).toContain('85/100');
    });

    it('should include risk level', () => {
      const result = makeAuditResult();
      const summary = generateSummaryLine(result);
      expect(summary).toContain('healthy');
    });

    it('should include dependency count', () => {
      const result = makeAuditResult();
      const summary = generateSummaryLine(result);
      expect(summary).toContain('50');
    });

    it('should include violation count', () => {
      const result = makeAuditResult();
      const summary = generateSummaryLine(result);
      expect(summary).toContain('3');
    });

    it('should be a single line', () => {
      const result = makeAuditResult();
      const summary = generateSummaryLine(result);
      expect(summary.split('\n')).toHaveLength(1);
    });
  });
});
