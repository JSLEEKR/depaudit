/**
 * Policy Engine
 *
 * Validates audit results against configurable policies.
 * Reads .depauditrc.json or accepts inline policy configuration.
 */

import * as fs from 'fs';
import * as path from 'path';
import { PolicyConfig, PolicyViolation, Severity, AuditResult, LicenseDetail, Advisory, HealthDetail } from '../types';
import { isCompatible, matchesPattern } from '../utils/spdx';

const SEVERITY_ORDER: Record<Severity, number> = {
  critical: 4,
  high: 3,
  moderate: 2,
  low: 1,
  info: 0,
};

const DEFAULT_POLICY: PolicyConfig = {
  allowedLicenses: [],
  deniedLicenses: [],
  minHealthScore: 30,
  maxSeverity: 'critical',
  failOn: 'high',
  ignorePackages: [],
  ignoreAdvisories: [],
  requireJustification: false,
  justifications: {},
  depth: Infinity,
  cacheTtl: 3600000,
};

const CONFIG_FILENAMES = [
  '.depauditrc.json',
  '.depauditrc.yaml',
  '.depauditrc.yml',
  '.depauditrc',
  'depaudit.config.json',
];

/**
 * Load policy from config file or use defaults
 */
export function loadPolicy(projectPath?: string, inlinePolicy?: PolicyConfig): PolicyConfig {
  const basePath = projectPath ?? process.cwd();
  let filePolicy: PolicyConfig = {};

  // Try to load from config file
  for (const filename of CONFIG_FILENAMES) {
    const filePath = path.resolve(basePath, filename);
    if (fs.existsSync(filePath)) {
      try {
        const content = fs.readFileSync(filePath, 'utf-8');
        filePolicy = JSON.parse(content);
        break;
      } catch {
        // Skip invalid config files
      }
    }
  }

  // Merge: defaults < file < inline
  return {
    ...DEFAULT_POLICY,
    ...filePolicy,
    ...inlinePolicy,
  };
}

/**
 * Check if a severity meets or exceeds the fail threshold
 */
export function severityMeetsThreshold(severity: Severity, threshold: Severity): boolean {
  return SEVERITY_ORDER[severity] >= SEVERITY_ORDER[threshold];
}

/**
 * Compare two severities
 */
export function compareSeverity(a: Severity, b: Severity): number {
  return SEVERITY_ORDER[a] - SEVERITY_ORDER[b];
}

/**
 * Get the numeric order for a severity
 */
export function severityToNumber(severity: Severity): number {
  return SEVERITY_ORDER[severity];
}

/**
 * Evaluate license violations against policy
 */
export function evaluateLicenseViolations(
  details: LicenseDetail[],
  policy: PolicyConfig,
  projectLicense?: string,
): PolicyViolation[] {
  const violations: PolicyViolation[] = [];

  for (const detail of details) {
    // Skip ignored packages
    if (policy.ignorePackages?.includes(detail.package)) continue;

    // Check denied licenses
    if (policy.deniedLicenses && policy.deniedLicenses.length > 0) {
      if (matchesPattern(detail.license, policy.deniedLicenses)) {
        violations.push({
          type: 'license',
          package: detail.package,
          version: detail.version,
          message: `License "${detail.license}" is in denied list`,
          severity: 'high',
        });
        continue;
      }
    }

    // Check allowed licenses
    if (policy.allowedLicenses && policy.allowedLicenses.length > 0) {
      if (!matchesPattern(detail.license, policy.allowedLicenses) && detail.license !== 'UNKNOWN') {
        violations.push({
          type: 'license',
          package: detail.package,
          version: detail.version,
          message: `License "${detail.license}" is not in allowed list`,
          severity: 'moderate',
        });
        continue;
      }
    }

    // Check compatibility with project license
    if (projectLicense && !detail.compatible) {
      violations.push({
        type: 'license',
        package: detail.package,
        version: detail.version,
        message: `License "${detail.license}" is incompatible with project license "${projectLicense}"`,
        severity: 'high',
      });
    }

    // Flag unknown licenses
    if (detail.license === 'UNKNOWN' || !detail.spdxValid) {
      violations.push({
        type: 'license',
        package: detail.package,
        version: detail.version,
        message: `Unknown or invalid license: "${detail.license}"`,
        severity: 'low',
      });
    }
  }

  return violations;
}

/**
 * Evaluate security violations against policy
 */
export function evaluateSecurityViolations(
  advisories: Advisory[],
  policy: PolicyConfig,
): PolicyViolation[] {
  const violations: PolicyViolation[] = [];

  for (const advisory of advisories) {
    // Skip ignored packages
    if (policy.ignorePackages?.includes(advisory.package)) continue;

    // Skip ignored advisories
    if (policy.ignoreAdvisories?.includes(advisory.id)) {
      // Check if justification is required
      if (policy.requireJustification && !policy.justifications?.[advisory.id]) {
        violations.push({
          type: 'security',
          package: advisory.package,
          version: advisory.version,
          message: `Advisory ${advisory.id} is ignored but missing justification`,
          severity: 'low',
        });
      }
      continue;
    }

    // Check against max severity
    if (policy.maxSeverity && severityMeetsThreshold(advisory.severity, policy.maxSeverity)) {
      // This is informational -- we always report advisories
    }

    violations.push({
      type: 'security',
      package: advisory.package,
      version: advisory.version,
      message: `${advisory.severity}: ${advisory.title} (${advisory.id})`,
      severity: advisory.severity,
    });
  }

  return violations;
}

/**
 * Evaluate health violations against policy
 */
export function evaluateHealthViolations(
  details: HealthDetail[],
  policy: PolicyConfig,
): PolicyViolation[] {
  const violations: PolicyViolation[] = [];
  const minScore = policy.minHealthScore ?? 30;

  for (const detail of details) {
    // Skip ignored packages
    if (policy.ignorePackages?.includes(detail.package)) continue;

    if (detail.deprecated) {
      violations.push({
        type: 'health',
        package: detail.package,
        version: detail.version,
        message: `Package is deprecated`,
        severity: 'high',
      });
    }

    if (detail.score < minScore && detail.status !== 'unknown') {
      const severity: Severity = detail.status === 'abandoned' ? 'moderate' : 'low';
      violations.push({
        type: 'health',
        package: detail.package,
        version: detail.version,
        message: `Health score ${detail.score}/100 is below threshold ${minScore} (${detail.status})`,
        severity,
      });
    }
  }

  return violations;
}

/**
 * Evaluate all violations and determine if audit should fail
 */
export function shouldFail(violations: PolicyViolation[], policy: PolicyConfig): boolean {
  const failOn = policy.failOn ?? 'high';
  return violations.some(v => severityMeetsThreshold(v.severity, failOn));
}

/**
 * Generate default policy configuration
 */
export function generateDefaultPolicy(): PolicyConfig {
  return {
    allowedLicenses: [
      'MIT',
      'ISC',
      'BSD-2-Clause',
      'BSD-3-Clause',
      'Apache-2.0',
      'Unlicense',
      'CC0-1.0',
      '0BSD',
      'BlueOak-1.0.0',
      'CC-BY-3.0',
      'CC-BY-4.0',
      'Zlib',
      'WTFPL',
      'Python-2.0',
    ],
    deniedLicenses: [
      'GPL-3.0-only',
      'GPL-3.0-or-later',
      'AGPL-3.0-only',
      'AGPL-3.0-or-later',
    ],
    minHealthScore: 30,
    failOn: 'high',
    ignorePackages: [],
    ignoreAdvisories: [],
    requireJustification: true,
    cacheTtl: 3600000,
  };
}

/**
 * Write default policy to file
 */
export function writeDefaultPolicy(projectPath?: string): string {
  const basePath = projectPath ?? process.cwd();
  const filePath = path.resolve(basePath, '.depauditrc.json');
  const policy = generateDefaultPolicy();
  fs.writeFileSync(filePath, JSON.stringify(policy, null, 2) + '\n', 'utf-8');
  return filePath;
}
