/**
 * Security Vulnerability Analyzer
 *
 * Scans dependencies for known CVEs and security advisories.
 * Uses npm audit JSON output and/or bundled advisory data.
 */

import { execSync } from 'child_process';
import * as path from 'path';
import { Advisory, SecurityReport, Severity, DependencyTree } from '../types';

export interface SecurityAnalyzerOptions {
  projectPath?: string;
  offline?: boolean;
  customAdvisories?: Advisory[];
}

/**
 * Analyze security vulnerabilities in the dependency tree
 */
export async function analyzeSecurity(
  tree: DependencyTree,
  options: SecurityAnalyzerOptions = {},
): Promise<SecurityReport> {
  const projectPath = options.projectPath ?? process.cwd();
  const advisories: Advisory[] = [];

  // Run npm audit if not offline
  if (!options.offline) {
    const npmAdvisories = runNpmAudit(projectPath);
    advisories.push(...npmAdvisories);
  }

  // Add custom advisories
  if (options.customAdvisories) {
    advisories.push(...options.customAdvisories);
  }

  // Filter advisories to only include packages in our tree
  const treePackages = new Set([...tree.nodes.keys()]);
  const relevantAdvisories = advisories.filter(a => treePackages.has(a.package));

  // Deduplicate by advisory ID
  const uniqueAdvisories = deduplicateAdvisories(relevantAdvisories);

  return {
    critical: uniqueAdvisories.filter(a => a.severity === 'critical').length,
    high: uniqueAdvisories.filter(a => a.severity === 'high').length,
    moderate: uniqueAdvisories.filter(a => a.severity === 'moderate').length,
    low: uniqueAdvisories.filter(a => a.severity === 'low').length,
    info: uniqueAdvisories.filter(a => a.severity === 'info').length,
    advisories: uniqueAdvisories,
  };
}

/**
 * Run npm audit and parse the JSON output
 */
export function runNpmAudit(projectPath: string): Advisory[] {
  try {
    const result = execSync('npm audit --json 2>/dev/null', {
      cwd: projectPath,
      encoding: 'utf-8',
      timeout: 30000,
      stdio: ['pipe', 'pipe', 'pipe'],
    });

    return parseNpmAuditOutput(result);
  } catch (error: unknown) {
    // npm audit exits with non-zero when vulnerabilities are found
    const err = error as { stdout?: string; status?: number };
    if (err.stdout) {
      return parseNpmAuditOutput(err.stdout);
    }
    return [];
  }
}

/**
 * Parse npm audit JSON output into Advisory objects
 */
export function parseNpmAuditOutput(jsonStr: string): Advisory[] {
  try {
    const data = JSON.parse(jsonStr);
    return parseNpmAuditData(data);
  } catch {
    return [];
  }
}

/**
 * Parse npm audit data object (v2 format)
 */
export function parseNpmAuditData(data: Record<string, unknown>): Advisory[] {
  const advisories: Advisory[] = [];

  // npm audit v2 format (npm 7+)
  const vulnerabilities = data.vulnerabilities as Record<string, NpmVulnerability> | undefined;
  if (vulnerabilities) {
    for (const [name, vuln] of Object.entries(vulnerabilities)) {
      if (vuln.via && Array.isArray(vuln.via)) {
        for (const via of vuln.via) {
          if (typeof via === 'object' && via !== null && 'title' in via) {
            const advisory = via as NpmAdvisoryVia;
            advisories.push({
              id: String(advisory.source ?? `npm-${name}-${advisory.title}`),
              package: name,
              version: vuln.range ?? '*',
              severity: normalizeSeverity(advisory.severity ?? vuln.severity ?? 'info'),
              title: advisory.title ?? 'Unknown vulnerability',
              url: advisory.url ?? '',
              fixAvailable: !!vuln.fixAvailable,
              fixVersion: typeof vuln.fixAvailable === 'object'
                ? (vuln.fixAvailable as { version?: string }).version
                : undefined,
              cwe: Array.isArray(advisory.cwe) ? advisory.cwe : [],
              cvss: advisory.cvss?.score,
            });
          }
        }
      }
    }
  }

  // npm audit v1 format (npm 6)
  const v1Advisories = data.advisories as Record<string, NpmV1Advisory> | undefined;
  if (v1Advisories && advisories.length === 0) {
    for (const [id, advisory] of Object.entries(v1Advisories)) {
      advisories.push({
        id: String(id),
        package: advisory.module_name ?? '',
        version: advisory.vulnerable_versions ?? '*',
        severity: normalizeSeverity(advisory.severity ?? 'info'),
        title: advisory.title ?? 'Unknown vulnerability',
        url: advisory.url ?? '',
        fixAvailable: !!advisory.patched_versions && advisory.patched_versions !== '<0.0.0',
        fixVersion: advisory.patched_versions,
        cwe: advisory.cwe ? [advisory.cwe] : [],
        cvss: advisory.cvss?.score,
      });
    }
  }

  return advisories;
}

/**
 * Create a security report from pre-built advisories (for testing)
 */
export function createSecurityReport(advisories: Advisory[]): SecurityReport {
  return {
    critical: advisories.filter(a => a.severity === 'critical').length,
    high: advisories.filter(a => a.severity === 'high').length,
    moderate: advisories.filter(a => a.severity === 'moderate').length,
    low: advisories.filter(a => a.severity === 'low').length,
    info: advisories.filter(a => a.severity === 'info').length,
    advisories,
  };
}

/**
 * Get advisories filtered by minimum severity
 */
export function filterBySeverity(advisories: Advisory[], minSeverity: Severity): Advisory[] {
  const order: Record<Severity, number> = {
    critical: 4,
    high: 3,
    moderate: 2,
    low: 1,
    info: 0,
  };
  const threshold = order[minSeverity];
  return advisories.filter(a => order[a.severity] >= threshold);
}

/**
 * Get advisories with available fixes
 */
export function getFixableAdvisories(advisories: Advisory[]): Advisory[] {
  return advisories.filter(a => a.fixAvailable);
}

/**
 * Group advisories by package
 */
export function groupByPackage(advisories: Advisory[]): Map<string, Advisory[]> {
  const groups = new Map<string, Advisory[]>();
  for (const advisory of advisories) {
    const existing = groups.get(advisory.package) ?? [];
    existing.push(advisory);
    groups.set(advisory.package, existing);
  }
  return groups;
}

// ─── Internal Types ──────────────────────────────────────────

interface NpmVulnerability {
  severity?: string;
  range?: string;
  via?: Array<NpmAdvisoryVia | string>;
  fixAvailable?: boolean | { version?: string };
}

interface NpmAdvisoryVia {
  source?: number;
  title?: string;
  url?: string;
  severity?: string;
  cwe?: string[];
  cvss?: { score?: number };
}

interface NpmV1Advisory {
  module_name?: string;
  title?: string;
  severity?: string;
  vulnerable_versions?: string;
  patched_versions?: string;
  url?: string;
  cwe?: string;
  cvss?: { score?: number };
}

// ─── Helpers ─────────────────────────────────────────────────

function normalizeSeverity(severity: string): Severity {
  const s = severity.toLowerCase();
  if (s === 'critical') return 'critical';
  if (s === 'high') return 'high';
  if (s === 'moderate' || s === 'medium') return 'moderate';
  if (s === 'low') return 'low';
  return 'info';
}

function deduplicateAdvisories(advisories: Advisory[]): Advisory[] {
  const seen = new Set<string>();
  const result: Advisory[] = [];
  for (const advisory of advisories) {
    const key = `${advisory.id}:${advisory.package}`;
    if (!seen.has(key)) {
      seen.add(key);
      result.push(advisory);
    }
  }
  return result;
}
