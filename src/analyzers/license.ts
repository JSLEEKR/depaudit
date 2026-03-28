/**
 * License Compliance Analyzer
 *
 * Analyzes dependency licenses for SPDX compliance and compatibility
 * with the project's own license.
 */

import { DependencyTree, LicenseDetail, LicenseReport, PolicyConfig } from '../types';
import { parseLicense, isCompatible, normalizeLicense } from '../utils/spdx';
import { RegistryClient } from '../utils/registry';

export interface LicenseAnalyzerOptions {
  projectLicense?: string;
  policy?: PolicyConfig;
  registryClient?: RegistryClient;
}

/**
 * Analyze licenses across the dependency tree
 */
export async function analyzeLicenses(
  tree: DependencyTree,
  options: LicenseAnalyzerOptions = {},
): Promise<LicenseReport> {
  const projectLicense = options.projectLicense ?? tree.rootLicense ?? 'MIT';
  const policy = options.policy;
  const registry = options.registryClient;
  const details: LicenseDetail[] = [];

  for (const [, node] of tree.nodes) {
    let license = node.license ?? null;

    // If no license from local resolution, try registry
    if (!license && registry) {
      const info = await registry.getPackageInfo(node.name, node.version);
      if (info?.license) {
        license = info.license;
      }
    }

    const normalized = normalizeLicense(license ?? '');
    const parsed = parseLicense(license);

    const compatible = isCompatible(
      normalized,
      projectLicense,
      policy?.allowedLicenses,
      policy?.deniedLicenses,
    );

    details.push({
      package: node.name,
      version: node.version,
      license: normalized,
      spdxValid: parsed.valid,
      compatible,
      isDirect: node.isDirect,
      path: node.path,
    });
  }

  const compliant = details.filter(d => d.compatible && d.spdxValid).length;
  const nonCompliant = details.filter(d => !d.compatible && d.license !== 'UNKNOWN').length;
  const unknown = details.filter(d => d.license === 'UNKNOWN' || (!d.spdxValid && d.compatible)).length;

  return {
    compliant,
    nonCompliant,
    unknown,
    details,
  };
}

/**
 * Create a license report from pre-built details (for testing)
 */
export function createLicenseReport(details: LicenseDetail[]): LicenseReport {
  const compliant = details.filter(d => d.compatible && d.spdxValid).length;
  const nonCompliant = details.filter(d => !d.compatible && d.license !== 'UNKNOWN').length;
  const unknown = details.filter(d => d.license === 'UNKNOWN' || (!d.spdxValid && d.compatible)).length;

  return { compliant, nonCompliant, unknown, details };
}

/**
 * Get a summary of license distribution
 */
export function getLicenseDistribution(report: LicenseReport): Map<string, number> {
  const dist = new Map<string, number>();
  for (const detail of report.details) {
    const count = dist.get(detail.license) ?? 0;
    dist.set(detail.license, count + 1);
  }
  return dist;
}

/**
 * Get non-compliant packages grouped by license
 */
export function getNonCompliantByLicense(report: LicenseReport): Map<string, string[]> {
  const groups = new Map<string, string[]>();
  for (const detail of report.details) {
    if (!detail.compatible) {
      const pkgs = groups.get(detail.license) ?? [];
      pkgs.push(`${detail.package}@${detail.version}`);
      groups.set(detail.license, pkgs);
    }
  }
  return groups;
}
