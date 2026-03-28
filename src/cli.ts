#!/usr/bin/env node

/**
 * depaudit CLI
 *
 * Unified dependency audit: license compliance, security vulnerabilities,
 * and maintainer health in one command.
 */

import { audit, licenseAudit, securityAudit, healthAudit } from './index';
import { generateReport, generateSummaryLine } from './core/report';
import { loadPolicy, writeDefaultPolicy, shouldFail } from './core/policy';
import { AuditOptions, ReportFormat, Severity } from './types';

interface CliArgs {
  command: string;
  path: string;
  format: ReportFormat;
  failOn?: Severity;
  depth?: number;
  cacheTtl?: number;
  policy?: string;
  offline: boolean;
  devDeps: boolean;
  quiet: boolean;
  help: boolean;
  version: boolean;
}

const VERSION = '1.0.0';

const HELP = `
  depaudit - Unified Dependency Audit CLI

  USAGE:
    depaudit [command] [options]

  COMMANDS:
    audit       Run full audit (license + security + health) [default]
    license     Run license compliance check only
    security    Run security vulnerability scan only
    health      Run package health analysis only
    init        Create default .depauditrc.json policy file

  OPTIONS:
    --format <text|json|sarif>   Output format (default: text)
    --fail-on <severity>         Exit 1 if severity >= threshold (critical|high|moderate|low)
    --depth <n>                  Limit dependency tree depth
    --cache-ttl <seconds>        Cache TTL for registry data (default: 3600)
    --policy <path>              Path to policy file
    --offline                    Skip registry/npm-audit network calls
    --dev                        Include devDependencies
    --quiet                      Only output summary line
    --path <dir>                 Project directory (default: cwd)
    -h, --help                   Show help
    -v, --version                Show version

  EXAMPLES:
    depaudit                           Full audit with defaults
    depaudit license                   License check only
    depaudit --format json             JSON output
    depaudit --fail-on high            CI mode: exit 1 on high+ severity
    depaudit audit --dev --depth 3     Include dev deps, limit depth
    depaudit init                      Create .depauditrc.json
`;

/**
 * Parse CLI arguments
 */
export function parseArgs(argv: string[]): CliArgs {
  const args: CliArgs = {
    command: 'audit',
    path: process.cwd(),
    format: 'text',
    offline: false,
    devDeps: false,
    quiet: false,
    help: false,
    version: false,
  };

  const positional: string[] = [];

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];

    switch (arg) {
      case '-h':
      case '--help':
        args.help = true;
        break;
      case '-v':
      case '--version':
        args.version = true;
        break;
      case '--format':
        args.format = (argv[++i] ?? 'text') as ReportFormat;
        break;
      case '--fail-on':
        args.failOn = argv[++i] as Severity;
        break;
      case '--depth':
        args.depth = parseInt(argv[++i] ?? '0', 10);
        break;
      case '--cache-ttl':
        args.cacheTtl = parseInt(argv[++i] ?? '3600', 10) * 1000;
        break;
      case '--policy':
        args.policy = argv[++i];
        break;
      case '--offline':
        args.offline = true;
        break;
      case '--dev':
        args.devDeps = true;
        break;
      case '--quiet':
      case '-q':
        args.quiet = true;
        break;
      case '--path':
        args.path = argv[++i] ?? process.cwd();
        break;
      default:
        if (!arg.startsWith('-')) {
          positional.push(arg);
        }
        break;
    }
  }

  if (positional.length > 0) {
    const validCommands = ['audit', 'license', 'security', 'health', 'init'];
    if (validCommands.includes(positional[0])) {
      args.command = positional[0];
    }
  }

  return args;
}

/**
 * Main CLI entry point
 */
export async function main(argv: string[] = process.argv.slice(2)): Promise<number> {
  const args = parseArgs(argv);

  if (args.help) {
    console.log(HELP);
    return 0;
  }

  if (args.version) {
    console.log(`depaudit v${VERSION}`);
    return 0;
  }

  // Init command
  if (args.command === 'init') {
    try {
      const filePath = writeDefaultPolicy(args.path);
      console.log(`Created policy file: ${filePath}`);
      return 0;
    } catch (error) {
      console.error(`Failed to create policy file: ${error}`);
      return 1;
    }
  }

  // Build audit options
  const options: AuditOptions = {
    path: args.path,
    format: args.format,
    failOn: args.failOn,
    depth: args.depth,
    cacheTtl: args.cacheTtl,
    offline: args.offline,
    includeDevDependencies: args.devDeps,
  };

  try {
    switch (args.command) {
      case 'license': {
        const report = await licenseAudit(options);
        if (args.format === 'json') {
          console.log(JSON.stringify(report, null, 2));
        } else {
          console.log(formatLicenseReport(report));
        }
        return report.nonCompliant > 0 && args.failOn ? 1 : 0;
      }

      case 'security': {
        const report = await securityAudit(options);
        if (args.format === 'json') {
          console.log(JSON.stringify(report, null, 2));
        } else {
          console.log(formatSecurityReport(report));
        }
        const hasSevere = args.failOn
          ? (report.critical > 0 || report.high > 0)
          : false;
        return hasSevere ? 1 : 0;
      }

      case 'health': {
        const report = await healthAudit(options);
        if (args.format === 'json') {
          console.log(JSON.stringify(report, null, 2));
        } else {
          console.log(formatHealthReport(report));
        }
        return report.abandoned > 0 && args.failOn ? 1 : 0;
      }

      case 'audit':
      default: {
        const result = await audit(options);

        if (args.quiet) {
          console.log(generateSummaryLine(result));
        } else {
          const output = generateReport(result, args.format);
          console.log(output);
        }

        // Determine exit code
        if (args.failOn) {
          return shouldFail(result.violations, { failOn: args.failOn }) ? 1 : 0;
        }
        return 0;
      }
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error(`Error: ${message}`);
    return 1;
  }
}

// ─── Sub-report Formatters ───────────────────────────────────

function formatLicenseReport(report: import('./types').LicenseReport): string {
  const lines = [
    '',
    '  License Compliance Report',
    `  Compliant: ${report.compliant} | Non-compliant: ${report.nonCompliant} | Unknown: ${report.unknown}`,
    '',
  ];
  for (const d of report.details.filter(d => !d.compatible)) {
    lines.push(`  ! ${d.package}@${d.version} - ${d.license} (${d.isDirect ? 'direct' : 'transitive'})`);
  }
  return lines.join('\n');
}

function formatSecurityReport(report: import('./types').SecurityReport): string {
  const lines = [
    '',
    '  Security Vulnerability Report',
    `  Critical: ${report.critical} | High: ${report.high} | Moderate: ${report.moderate} | Low: ${report.low}`,
    '',
  ];
  for (const a of report.advisories) {
    const fix = a.fixAvailable ? `fix: ${a.fixVersion ?? 'available'}` : 'no fix';
    lines.push(`  [${a.severity}] ${a.package} - ${a.title} (${fix})`);
  }
  return lines.join('\n');
}

function formatHealthReport(report: import('./types').HealthReport): string {
  const lines = [
    '',
    '  Package Health Report',
    `  Healthy: ${report.healthy} | At Risk: ${report.atRisk} | Abandoned: ${report.abandoned} | Unknown: ${report.unknown}`,
    '',
  ];
  const sorted = [...report.details].sort((a, b) => a.score - b.score);
  for (const d of sorted.filter(d => d.status !== 'healthy' && d.status !== 'unknown')) {
    lines.push(`  [${d.score}/100] ${d.package}@${d.version} (${d.status})`);
  }
  return lines.join('\n');
}

// Run if called directly
if (require.main === module) {
  main().then(code => process.exit(code));
}
