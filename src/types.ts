/**
 * Core types for depaudit
 */

// ─── License Types ───────────────────────────────────────────

export interface LicenseDetail {
  package: string;
  version: string;
  license: string;
  spdxValid: boolean;
  compatible: boolean;
  isDirect: boolean;
  path: string[];
}

export interface LicenseReport {
  compliant: number;
  nonCompliant: number;
  unknown: number;
  details: LicenseDetail[];
}

// ─── Security Types ──────────────────────────────────────────

export type Severity = 'critical' | 'high' | 'moderate' | 'low' | 'info';

export interface Advisory {
  id: string;
  package: string;
  version: string;
  severity: Severity;
  title: string;
  url: string;
  fixAvailable: boolean;
  fixVersion?: string;
  cwe: string[];
  cvss?: number;
}

export interface SecurityReport {
  critical: number;
  high: number;
  moderate: number;
  low: number;
  info: number;
  advisories: Advisory[];
}

// ─── Health Types ────────────────────────────────────────────

export type HealthStatus = 'healthy' | 'at-risk' | 'abandoned' | 'unknown';

export interface HealthDetail {
  package: string;
  version: string;
  score: number;
  status: HealthStatus;
  lastPublish: string | null;
  daysSincePublish: number | null;
  weeklyDownloads: number | null;
  maintainerCount: number;
  hasRepository: boolean;
  deprecated: boolean;
  isDirect: boolean;
}

export interface HealthReport {
  healthy: number;
  atRisk: number;
  abandoned: number;
  unknown: number;
  details: HealthDetail[];
}

// ─── Policy Types ────────────────────────────────────────────

export interface PolicyConfig {
  allowedLicenses?: string[];
  deniedLicenses?: string[];
  minHealthScore?: number;
  maxSeverity?: Severity;
  failOn?: Severity;
  ignorePackages?: string[];
  ignoreAdvisories?: string[];
  requireJustification?: boolean;
  justifications?: Record<string, string>;
  depth?: number;
  cacheTtl?: number;
}

export interface PolicyViolation {
  type: 'license' | 'security' | 'health';
  package: string;
  version: string;
  message: string;
  severity: Severity;
}

// ─── Audit Types ─────────────────────────────────────────────

export interface AuditOptions {
  path?: string;
  policy?: PolicyConfig;
  format?: 'text' | 'json' | 'sarif';
  failOn?: Severity;
  depth?: number;
  cacheTtl?: number;
  includeDevDependencies?: boolean;
  offline?: boolean;
}

export interface AuditResult {
  score: number;
  totalDependencies: number;
  directDependencies: number;
  transitiveDependencies: number;
  license: LicenseReport;
  security: SecurityReport;
  health: HealthReport;
  violations: PolicyViolation[];
  timestamp: string;
  duration: number;
}

// ─── Dependency Tree Types ───────────────────────────────────

export interface PackageJsonData {
  name?: string;
  version?: string;
  license?: string;
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
  peerDependencies?: Record<string, string>;
}

export interface DependencyNode {
  name: string;
  version: string;
  license?: string;
  isDirect: boolean;
  depth: number;
  path: string[];
  dependencies: DependencyNode[];
}

export interface DependencyTree {
  root: string;
  rootVersion: string;
  rootLicense?: string;
  nodes: Map<string, DependencyNode>;
  directCount: number;
  transitiveCount: number;
  totalCount: number;
}

// ─── Registry Types ──────────────────────────────────────────

export interface RegistryPackageInfo {
  name: string;
  version: string;
  license: string | null;
  description: string;
  maintainers: string[];
  lastPublish: string;
  repository: string | null;
  deprecated: boolean | string;
  downloads?: number;
}

// ─── Report Types ────────────────────────────────────────────

export type ReportFormat = 'text' | 'json' | 'sarif';

export interface SarifResult {
  ruleId: string;
  level: 'error' | 'warning' | 'note';
  message: { text: string };
  locations: Array<{
    physicalLocation: {
      artifactLocation: { uri: string };
    };
  }>;
}

export interface SarifReport {
  $schema: string;
  version: string;
  runs: Array<{
    tool: {
      driver: {
        name: string;
        version: string;
        rules: Array<{
          id: string;
          shortDescription: { text: string };
        }>;
      };
    };
    results: SarifResult[];
  }>;
}

// ─── Cache Types ─────────────────────────────────────────────

export interface CacheEntry<T> {
  data: T;
  timestamp: number;
  ttl: number;
}
