/**
 * Unified Risk Scorer
 *
 * Calculates overall project risk score from individual analyzer results.
 * Score: 0-100 (higher = healthier)
 */

import { AuditResult, LicenseReport, SecurityReport, HealthReport, PolicyViolation, Severity } from '../types';

// Weight distribution for overall score
const WEIGHTS = {
  license: 0.30,    // 30% of total score
  security: 0.45,   // 45% of total score (most critical)
  health: 0.25,     // 25% of total score
};

// Penalty points per severity level
const SEVERITY_PENALTY: Record<Severity, number> = {
  critical: 25,
  high: 15,
  moderate: 8,
  low: 3,
  info: 1,
};

/**
 * Calculate the overall project score from individual reports
 */
export function calculateOverallScore(
  licenseReport: LicenseReport,
  securityReport: SecurityReport,
  healthReport: HealthReport,
): number {
  const licenseScore = calculateLicenseScore(licenseReport);
  const securityScore = calculateSecurityScore(securityReport);
  const healthScore = calculateHealthScore(healthReport);

  const weighted =
    licenseScore * WEIGHTS.license +
    securityScore * WEIGHTS.security +
    healthScore * WEIGHTS.health;

  return Math.round(Math.max(0, Math.min(100, weighted)));
}

/**
 * Calculate license compliance score (0-100)
 */
export function calculateLicenseScore(report: LicenseReport): number {
  const total = report.compliant + report.nonCompliant + report.unknown;
  if (total === 0) return 100;

  const compliantRatio = report.compliant / total;
  const unknownPenalty = (report.unknown / total) * 20;
  const nonCompliantPenalty = (report.nonCompliant / total) * 50;

  return Math.round(Math.max(0, 100 * compliantRatio - unknownPenalty - nonCompliantPenalty));
}

/**
 * Calculate security score (0-100)
 */
export function calculateSecurityScore(report: SecurityReport): number {
  let score = 100;

  score -= report.critical * SEVERITY_PENALTY.critical;
  score -= report.high * SEVERITY_PENALTY.high;
  score -= report.moderate * SEVERITY_PENALTY.moderate;
  score -= report.low * SEVERITY_PENALTY.low;
  score -= report.info * SEVERITY_PENALTY.info;

  return Math.max(0, Math.min(100, Math.round(score)));
}

/**
 * Calculate health score (0-100)
 * Average of individual package health scores
 */
export function calculateHealthScore(report: HealthReport): number {
  const total = report.healthy + report.atRisk + report.abandoned + report.unknown;
  if (total === 0) return 100;

  // Weight: healthy=100, atRisk=50, abandoned=10, unknown=40
  const weightedSum =
    report.healthy * 100 +
    report.atRisk * 50 +
    report.abandoned * 10 +
    report.unknown * 40;

  return Math.round(weightedSum / total);
}

/**
 * Calculate violation severity score
 */
export function calculateViolationScore(violations: PolicyViolation[]): number {
  if (violations.length === 0) return 100;

  let totalPenalty = 0;
  for (const v of violations) {
    totalPenalty += SEVERITY_PENALTY[v.severity];
  }

  return Math.max(0, 100 - totalPenalty);
}

/**
 * Get risk level from score
 */
export function getRiskLevel(score: number): 'critical' | 'high' | 'moderate' | 'low' | 'healthy' {
  if (score >= 80) return 'healthy';
  if (score >= 60) return 'low';
  if (score >= 40) return 'moderate';
  if (score >= 20) return 'high';
  return 'critical';
}

/**
 * Get risk level color for terminal output
 */
export function getRiskColor(level: string): string {
  switch (level) {
    case 'healthy': return '\x1b[32m'; // green
    case 'low': return '\x1b[33m';     // yellow
    case 'moderate': return '\x1b[33m'; // yellow
    case 'high': return '\x1b[31m';    // red
    case 'critical': return '\x1b[91m'; // bright red
    default: return '\x1b[0m';
  }
}

/**
 * Generate score summary
 */
export function scoreSummary(
  overall: number,
  license: number,
  security: number,
  health: number,
): string {
  const level = getRiskLevel(overall);
  return [
    `Overall Score: ${overall}/100 (${level})`,
    `  License:  ${license}/100 (weight: ${WEIGHTS.license * 100}%)`,
    `  Security: ${security}/100 (weight: ${WEIGHTS.security * 100}%)`,
    `  Health:   ${health}/100 (weight: ${WEIGHTS.health * 100}%)`,
  ].join('\n');
}
