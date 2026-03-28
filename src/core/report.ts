/**
 * Report Generator
 *
 * Generates audit reports in multiple formats: text (terminal), JSON, SARIF.
 */

import { AuditResult, PolicyViolation, ReportFormat, SarifReport, Severity } from '../types';
import { getRiskLevel, getRiskColor } from './scorer';

const RESET = '\x1b[0m';
const BOLD = '\x1b[1m';
const DIM = '\x1b[2m';
const RED = '\x1b[31m';
const GREEN = '\x1b[32m';
const YELLOW = '\x1b[33m';
const BLUE = '\x1b[34m';
const BRIGHT_RED = '\x1b[91m';
const CYAN = '\x1b[36m';

/**
 * Generate report in the specified format
 */
export function generateReport(result: AuditResult, format: ReportFormat): string {
  switch (format) {
    case 'json':
      return generateJsonReport(result);
    case 'sarif':
      return generateSarifReport(result);
    case 'text':
    default:
      return generateTextReport(result);
  }
}

/**
 * Generate human-readable text report for terminal
 */
export function generateTextReport(result: AuditResult): string {
  const lines: string[] = [];
  const riskLevel = getRiskLevel(result.score);
  const riskColor = getRiskColor(riskLevel);

  // Header
  lines.push('');
  lines.push(`${BOLD}  depaudit - Dependency Audit Report${RESET}`);
  lines.push(`${DIM}  ${'─'.repeat(50)}${RESET}`);
  lines.push('');

  // Overall Score
  lines.push(`  ${BOLD}Overall Score:${RESET} ${riskColor}${result.score}/100 (${riskLevel})${RESET}`);
  lines.push(`  ${DIM}Dependencies: ${result.totalDependencies} total (${result.directDependencies} direct, ${result.transitiveDependencies} transitive)${RESET}`);
  lines.push(`  ${DIM}Duration: ${result.duration}ms${RESET}`);
  lines.push('');

  // License Section
  lines.push(`  ${BOLD}${BLUE}License Compliance${RESET}`);
  lines.push(`  ${GREEN}Compliant:${RESET}     ${result.license.compliant}`);
  lines.push(`  ${RED}Non-compliant:${RESET} ${result.license.nonCompliant}`);
  lines.push(`  ${YELLOW}Unknown:${RESET}       ${result.license.unknown}`);

  if (result.license.nonCompliant > 0) {
    lines.push('');
    const nonCompliant = result.license.details.filter(d => !d.compatible);
    for (const detail of nonCompliant.slice(0, 10)) {
      lines.push(`    ${RED}!${RESET} ${detail.package}@${detail.version} - ${detail.license}`);
      if (detail.path.length > 2) {
        lines.push(`      ${DIM}via: ${detail.path.join(' > ')}${RESET}`);
      }
    }
    if (nonCompliant.length > 10) {
      lines.push(`    ${DIM}... and ${nonCompliant.length - 10} more${RESET}`);
    }
  }
  lines.push('');

  // Security Section
  lines.push(`  ${BOLD}${RED}Security Vulnerabilities${RESET}`);
  const secCounts = [
    result.security.critical > 0 ? `${BRIGHT_RED}${result.security.critical} critical${RESET}` : null,
    result.security.high > 0 ? `${RED}${result.security.high} high${RESET}` : null,
    result.security.moderate > 0 ? `${YELLOW}${result.security.moderate} moderate${RESET}` : null,
    result.security.low > 0 ? `${DIM}${result.security.low} low${RESET}` : null,
  ].filter(Boolean);

  if (secCounts.length === 0) {
    lines.push(`  ${GREEN}No vulnerabilities found${RESET}`);
  } else {
    lines.push(`  ${secCounts.join(' | ')}`);
    lines.push('');
    for (const advisory of result.security.advisories.slice(0, 10)) {
      const sevColor = getSeverityColor(advisory.severity);
      const fix = advisory.fixAvailable
        ? `${GREEN}fix: ${advisory.fixVersion ?? 'available'}${RESET}`
        : `${RED}no fix${RESET}`;
      lines.push(`    ${sevColor}[${advisory.severity}]${RESET} ${advisory.package} - ${advisory.title} (${fix})`);
    }
    if (result.security.advisories.length > 10) {
      lines.push(`    ${DIM}... and ${result.security.advisories.length - 10} more${RESET}`);
    }
  }
  lines.push('');

  // Health Section
  lines.push(`  ${BOLD}${CYAN}Package Health${RESET}`);
  lines.push(`  ${GREEN}Healthy:${RESET}   ${result.health.healthy}`);
  lines.push(`  ${YELLOW}At risk:${RESET}   ${result.health.atRisk}`);
  lines.push(`  ${RED}Abandoned:${RESET} ${result.health.abandoned}`);
  lines.push(`  ${DIM}Unknown:${RESET}   ${result.health.unknown}`);

  const unhealthy = result.health.details
    .filter(d => d.status === 'abandoned' || d.status === 'at-risk')
    .sort((a, b) => a.score - b.score);
  if (unhealthy.length > 0) {
    lines.push('');
    for (const detail of unhealthy.slice(0, 10)) {
      const statusColor = detail.status === 'abandoned' ? RED : YELLOW;
      const extras: string[] = [];
      if (detail.deprecated) extras.push('deprecated');
      if (detail.maintainerCount <= 1) extras.push('single maintainer');
      if (detail.daysSincePublish && detail.daysSincePublish > 365) {
        extras.push(`${Math.floor(detail.daysSincePublish / 30)}mo since update`);
      }
      lines.push(`    ${statusColor}[${detail.score}/100]${RESET} ${detail.package}@${detail.version} (${extras.join(', ') || detail.status})`);
    }
    if (unhealthy.length > 10) {
      lines.push(`    ${DIM}... and ${unhealthy.length - 10} more${RESET}`);
    }
  }
  lines.push('');

  // Violations Section
  if (result.violations.length > 0) {
    lines.push(`  ${BOLD}${RED}Policy Violations (${result.violations.length})${RESET}`);
    lines.push('');
    for (const violation of result.violations.slice(0, 15)) {
      const sevColor = getSeverityColor(violation.severity);
      lines.push(`    ${sevColor}[${violation.type}/${violation.severity}]${RESET} ${violation.package}@${violation.version}`);
      lines.push(`      ${violation.message}`);
    }
    if (result.violations.length > 15) {
      lines.push(`    ${DIM}... and ${result.violations.length - 15} more${RESET}`);
    }
    lines.push('');
  }

  // Footer
  lines.push(`${DIM}  ${'─'.repeat(50)}${RESET}`);
  lines.push(`  ${DIM}Generated by depaudit at ${result.timestamp}${RESET}`);
  lines.push('');

  return lines.join('\n');
}

/**
 * Generate JSON report
 */
export function generateJsonReport(result: AuditResult): string {
  return JSON.stringify(result, null, 2);
}

/**
 * Generate SARIF report for CI/CD integration
 */
export function generateSarifReport(result: AuditResult): string {
  const sarif: SarifReport = {
    $schema: 'https://raw.githubusercontent.com/oasis-tcs/sarif-spec/master/Schemata/sarif-schema-2.1.0.json',
    version: '2.1.0',
    runs: [{
      tool: {
        driver: {
          name: 'depaudit',
          version: '1.0.0',
          rules: buildSarifRules(result.violations),
        },
      },
      results: result.violations.map(v => ({
        ruleId: `depaudit/${v.type}`,
        level: sarifLevel(v.severity),
        message: { text: `${v.package}@${v.version}: ${v.message}` },
        locations: [{
          physicalLocation: {
            artifactLocation: { uri: 'package.json' },
          },
        }],
      })),
    }],
  };

  return JSON.stringify(sarif, null, 2);
}

/**
 * Generate a compact summary line
 */
export function generateSummaryLine(result: AuditResult): string {
  const riskLevel = getRiskLevel(result.score);
  const parts = [
    `Score: ${result.score}/100 (${riskLevel})`,
    `Deps: ${result.totalDependencies}`,
    `License: ${result.license.nonCompliant} issues`,
    `Security: ${result.security.critical + result.security.high} critical/high`,
    `Health: ${result.health.abandoned} abandoned`,
    `Violations: ${result.violations.length}`,
  ];
  return parts.join(' | ');
}

// ─── Helpers ─────────────────────────────────────────────────

function getSeverityColor(severity: Severity): string {
  switch (severity) {
    case 'critical': return BRIGHT_RED;
    case 'high': return RED;
    case 'moderate': return YELLOW;
    case 'low': return DIM;
    case 'info': return DIM;
    default: return RESET;
  }
}

function sarifLevel(severity: Severity): 'error' | 'warning' | 'note' {
  switch (severity) {
    case 'critical':
    case 'high':
      return 'error';
    case 'moderate':
      return 'warning';
    default:
      return 'note';
  }
}

function buildSarifRules(violations: PolicyViolation[]): Array<{ id: string; shortDescription: { text: string } }> {
  const ruleIds = new Set(violations.map(v => `depaudit/${v.type}`));
  return [...ruleIds].map(id => ({
    id,
    shortDescription: { text: `depaudit ${id.split('/')[1]} check` },
  }));
}
