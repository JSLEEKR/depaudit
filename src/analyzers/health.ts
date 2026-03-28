/**
 * Package Health Analyzer
 *
 * Scores dependencies based on maintenance health indicators:
 * - Last publish date
 * - Download count
 * - Number of maintainers
 * - Repository existence
 * - Deprecation status
 */

import { DependencyTree, HealthDetail, HealthReport, HealthStatus } from '../types';
import { RegistryClient } from '../utils/registry';

export interface HealthAnalyzerOptions {
  registryClient?: RegistryClient;
  staleThresholdDays?: number;
  minDownloads?: number;
}

// Scoring weights
const HEALTH_WEIGHTS = {
  freshness: 30,       // Last publish recency
  popularity: 25,      // Download count
  maintainers: 20,     // Number of maintainers (bus factor)
  repository: 15,      // Has accessible repository
  deprecation: 10,     // Not deprecated
};

/**
 * Analyze health of all dependencies in the tree
 */
export async function analyzeHealth(
  tree: DependencyTree,
  options: HealthAnalyzerOptions = {},
): Promise<HealthReport> {
  const registry = options.registryClient ?? new RegistryClient({ offline: true });
  const details: HealthDetail[] = [];

  for (const [, node] of tree.nodes) {
    const detail = await analyzePackageHealth(node.name, node.version, node.isDirect, registry, options);
    details.push(detail);
  }

  return createHealthReport(details);
}

/**
 * Analyze health of a single package
 */
export async function analyzePackageHealth(
  name: string,
  version: string,
  isDirect: boolean,
  registry: RegistryClient,
  options: HealthAnalyzerOptions = {},
): Promise<HealthDetail> {
  const staleThreshold = options.staleThresholdDays ?? 365;

  const info = await registry.getPackageInfo(name, version);
  const downloads = await registry.getDownloads(name);

  if (!info) {
    return {
      package: name,
      version,
      score: 0,
      status: 'unknown',
      lastPublish: null,
      daysSincePublish: null,
      weeklyDownloads: downloads,
      maintainerCount: 0,
      hasRepository: false,
      deprecated: false,
      isDirect,
    };
  }

  const now = Date.now();
  const lastPublishDate = info.lastPublish ? new Date(info.lastPublish).getTime() : 0;
  const daysSincePublish = lastPublishDate > 0
    ? Math.floor((now - lastPublishDate) / (1000 * 60 * 60 * 24))
    : null;

  const score = calculateHealthScore({
    daysSincePublish,
    weeklyDownloads: downloads,
    maintainerCount: info.maintainers.length,
    hasRepository: !!info.repository,
    deprecated: !!info.deprecated,
    staleThreshold,
  });

  const status = getHealthStatus(score, !!info.deprecated);

  return {
    package: name,
    version,
    score,
    status,
    lastPublish: info.lastPublish || null,
    daysSincePublish,
    weeklyDownloads: downloads,
    maintainerCount: info.maintainers.length,
    hasRepository: !!info.repository,
    deprecated: !!info.deprecated,
    isDirect,
  };
}

/**
 * Calculate health score from individual factors
 */
export function calculateHealthScore(factors: {
  daysSincePublish: number | null;
  weeklyDownloads: number | null;
  maintainerCount: number;
  hasRepository: boolean;
  deprecated: boolean;
  staleThreshold: number;
}): number {
  let score = 0;

  // Deprecation check (instant penalty)
  if (factors.deprecated) return 5;

  // Freshness score (0-30)
  if (factors.daysSincePublish !== null) {
    if (factors.daysSincePublish < 30) {
      score += HEALTH_WEIGHTS.freshness;
    } else if (factors.daysSincePublish < 90) {
      score += HEALTH_WEIGHTS.freshness * 0.9;
    } else if (factors.daysSincePublish < 180) {
      score += HEALTH_WEIGHTS.freshness * 0.7;
    } else if (factors.daysSincePublish < factors.staleThreshold) {
      score += HEALTH_WEIGHTS.freshness * 0.4;
    } else {
      score += HEALTH_WEIGHTS.freshness * 0.1;
    }
  }

  // Popularity score (0-25)
  if (factors.weeklyDownloads !== null) {
    if (factors.weeklyDownloads > 1000000) {
      score += HEALTH_WEIGHTS.popularity;
    } else if (factors.weeklyDownloads > 100000) {
      score += HEALTH_WEIGHTS.popularity * 0.9;
    } else if (factors.weeklyDownloads > 10000) {
      score += HEALTH_WEIGHTS.popularity * 0.7;
    } else if (factors.weeklyDownloads > 1000) {
      score += HEALTH_WEIGHTS.popularity * 0.5;
    } else if (factors.weeklyDownloads > 100) {
      score += HEALTH_WEIGHTS.popularity * 0.3;
    } else {
      score += HEALTH_WEIGHTS.popularity * 0.1;
    }
  }

  // Maintainer score (0-20)
  if (factors.maintainerCount >= 3) {
    score += HEALTH_WEIGHTS.maintainers;
  } else if (factors.maintainerCount === 2) {
    score += HEALTH_WEIGHTS.maintainers * 0.7;
  } else if (factors.maintainerCount === 1) {
    score += HEALTH_WEIGHTS.maintainers * 0.4;
  }

  // Repository score (0-15)
  if (factors.hasRepository) {
    score += HEALTH_WEIGHTS.repository;
  }

  // Non-deprecated score (0-10)
  if (!factors.deprecated) {
    score += HEALTH_WEIGHTS.deprecation;
  }

  return Math.round(Math.max(0, Math.min(100, score)));
}

/**
 * Determine health status from score
 */
export function getHealthStatus(score: number, deprecated: boolean): HealthStatus {
  if (deprecated) return 'abandoned';
  if (score >= 50) return 'healthy';
  if (score >= 30) return 'at-risk';
  if (score > 0) return 'abandoned';
  return 'unknown';
}

/**
 * Create a health report from details
 */
export function createHealthReport(details: HealthDetail[]): HealthReport {
  return {
    healthy: details.filter(d => d.status === 'healthy').length,
    atRisk: details.filter(d => d.status === 'at-risk').length,
    abandoned: details.filter(d => d.status === 'abandoned').length,
    unknown: details.filter(d => d.status === 'unknown').length,
    details,
  };
}

/**
 * Get the most at-risk dependencies (sorted by score ascending)
 */
export function getMostAtRisk(report: HealthReport, limit: number = 10): HealthDetail[] {
  return [...report.details]
    .filter(d => d.status !== 'unknown')
    .sort((a, b) => a.score - b.score)
    .slice(0, limit);
}

/**
 * Get deprecated packages
 */
export function getDeprecated(report: HealthReport): HealthDetail[] {
  return report.details.filter(d => d.deprecated);
}

/**
 * Get packages with single maintainer (bus factor risk)
 */
export function getSingleMaintainer(report: HealthReport): HealthDetail[] {
  return report.details.filter(d => d.maintainerCount === 1 && d.isDirect);
}
