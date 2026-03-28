/**
 * depaudit - Unified Dependency Audit
 *
 * Programmatic API for license compliance, security scanning,
 * and maintainer health analysis.
 */

import { AuditOptions, AuditResult, PolicyConfig, LicenseReport, SecurityReport, HealthReport } from './types';
import { resolveDependencyTree, createTreeFromData } from './core/resolver';
import { loadPolicy, evaluateLicenseViolations, evaluateSecurityViolations, evaluateHealthViolations, shouldFail } from './core/policy';
import { calculateOverallScore, calculateLicenseScore, calculateSecurityScore, calculateHealthScore } from './core/scorer';
import { analyzeLicenses } from './analyzers/license';
import { analyzeSecurity } from './analyzers/security';
import { analyzeHealth } from './analyzers/health';
import { generateReport } from './core/report';
import { RegistryClient } from './utils/registry';
import { Cache } from './utils/cache';

export { AuditOptions, AuditResult, PolicyConfig, LicenseReport, SecurityReport, HealthReport } from './types';
export { resolveDependencyTree, createTreeFromData } from './core/resolver';
export { loadPolicy, shouldFail, generateDefaultPolicy, writeDefaultPolicy } from './core/policy';
export { analyzeLicenses, createLicenseReport, getLicenseDistribution } from './analyzers/license';
export { analyzeSecurity, createSecurityReport, filterBySeverity, groupByPackage } from './analyzers/security';
export { analyzeHealth, createHealthReport, getMostAtRisk, getDeprecated } from './analyzers/health';
export { generateReport, generateTextReport, generateJsonReport, generateSarifReport, generateSummaryLine } from './core/report';
export { calculateOverallScore, calculateLicenseScore, calculateSecurityScore, calculateHealthScore, getRiskLevel } from './core/scorer';
export { parseLicense, isCompatible, normalizeLicense, categorize, isKnownLicense } from './utils/spdx';
export { RegistryClient } from './utils/registry';
export { Cache } from './utils/cache';

/**
 * Run a full audit on a project
 */
export async function audit(options: AuditOptions = {}): Promise<AuditResult> {
  const startTime = Date.now();
  const projectPath = options.path ?? process.cwd();
  const policy = loadPolicy(projectPath, options.policy);

  // Set up registry client
  const cache = new Cache(options.cacheTtl ?? policy.cacheTtl ?? 3600000);
  const registry = new RegistryClient({
    cache,
    offline: options.offline ?? false,
  });

  // Resolve dependency tree
  const tree = resolveDependencyTree({
    path: projectPath,
    depth: options.depth ?? policy.depth,
    includeDevDependencies: options.includeDevDependencies ?? false,
  });

  // Run analyzers in parallel
  const [licenseReport, securityReport, healthReport] = await Promise.all([
    analyzeLicenses(tree, {
      projectLicense: tree.rootLicense,
      policy,
      registryClient: registry,
    }),
    analyzeSecurity(tree, {
      projectPath,
      offline: options.offline,
    }),
    analyzeHealth(tree, {
      registryClient: registry,
    }),
  ]);

  // Evaluate violations
  const licenseViolations = evaluateLicenseViolations(licenseReport.details, policy, tree.rootLicense);
  const securityViolations = evaluateSecurityViolations(securityReport.advisories, policy);
  const healthViolations = evaluateHealthViolations(healthReport.details, policy);
  const allViolations = [...licenseViolations, ...securityViolations, ...healthViolations];

  // Calculate scores
  const score = calculateOverallScore(licenseReport, securityReport, healthReport);

  const result: AuditResult = {
    score,
    totalDependencies: tree.totalCount,
    directDependencies: tree.directCount,
    transitiveDependencies: tree.transitiveCount,
    license: licenseReport,
    security: securityReport,
    health: healthReport,
    violations: allViolations,
    timestamp: new Date().toISOString(),
    duration: Date.now() - startTime,
  };

  return result;
}

/**
 * Run only license analysis
 */
export async function licenseAudit(options: AuditOptions = {}): Promise<LicenseReport> {
  const projectPath = options.path ?? process.cwd();
  const policy = loadPolicy(projectPath, options.policy);
  const cache = new Cache(options.cacheTtl ?? 3600000);
  const registry = new RegistryClient({ cache, offline: options.offline ?? false });

  const tree = resolveDependencyTree({
    path: projectPath,
    depth: options.depth ?? policy.depth,
    includeDevDependencies: options.includeDevDependencies ?? false,
  });

  return analyzeLicenses(tree, {
    projectLicense: tree.rootLicense,
    policy,
    registryClient: registry,
  });
}

/**
 * Run only security analysis
 */
export async function securityAudit(options: AuditOptions = {}): Promise<SecurityReport> {
  const projectPath = options.path ?? process.cwd();
  const policy = loadPolicy(projectPath, options.policy);

  const tree = resolveDependencyTree({
    path: projectPath,
    depth: options.depth ?? policy.depth,
    includeDevDependencies: options.includeDevDependencies ?? false,
  });

  return analyzeSecurity(tree, {
    projectPath,
    offline: options.offline,
  });
}

/**
 * Run only health analysis
 */
export async function healthAudit(options: AuditOptions = {}): Promise<HealthReport> {
  const projectPath = options.path ?? process.cwd();
  const policy = loadPolicy(projectPath, options.policy);
  const cache = new Cache(options.cacheTtl ?? 3600000);
  const registry = new RegistryClient({ cache, offline: options.offline ?? false });

  const tree = resolveDependencyTree({
    path: projectPath,
    depth: options.depth ?? policy.depth,
    includeDevDependencies: options.includeDevDependencies ?? false,
  });

  return analyzeHealth(tree, { registryClient: registry });
}
