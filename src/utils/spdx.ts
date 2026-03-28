/**
 * SPDX License Expression Parser & Compatibility Checker
 *
 * Handles SPDX license identifiers, compound expressions (AND/OR/WITH),
 * and compatibility checking against project license requirements.
 */

// ─── Known SPDX License Categories ──────────────────────────

const PERMISSIVE_LICENSES = new Set([
  'MIT',
  'ISC',
  'BSD-2-Clause',
  'BSD-3-Clause',
  'Apache-2.0',
  'Unlicense',
  'CC0-1.0',
  '0BSD',
  'BlueOak-1.0.0',
  'MIT-0',
  'Zlib',
  'BSL-1.0',
  'PostgreSQL',
  'X11',
  'Artistic-2.0',
  'curl',
  'WTFPL',
]);

const COPYLEFT_WEAK_LICENSES = new Set([
  'LGPL-2.0-only',
  'LGPL-2.0-or-later',
  'LGPL-2.1-only',
  'LGPL-2.1-or-later',
  'LGPL-3.0-only',
  'LGPL-3.0-or-later',
  'MPL-2.0',
  'EPL-1.0',
  'EPL-2.0',
  'CDDL-1.0',
  'CPL-1.0',
]);

const COPYLEFT_STRONG_LICENSES = new Set([
  'GPL-2.0-only',
  'GPL-2.0-or-later',
  'GPL-3.0-only',
  'GPL-3.0-or-later',
  'AGPL-3.0-only',
  'AGPL-3.0-or-later',
  'EUPL-1.1',
  'EUPL-1.2',
  'CECILL-2.1',
  'OSL-3.0',
]);

// Common non-standard license strings mapped to SPDX
const LICENSE_ALIASES: Record<string, string> = {
  'MIT': 'MIT',
  'ISC': 'ISC',
  'BSD': 'BSD-2-Clause',
  'BSD-2': 'BSD-2-Clause',
  'BSD-3': 'BSD-3-Clause',
  'Apache 2.0': 'Apache-2.0',
  'Apache-2': 'Apache-2.0',
  'Apache2': 'Apache-2.0',
  'Apache License 2.0': 'Apache-2.0',
  'Apache License, Version 2.0': 'Apache-2.0',
  'GPLv2': 'GPL-2.0-only',
  'GPLv3': 'GPL-3.0-only',
  'GPL-2.0': 'GPL-2.0-only',
  'GPL-3.0': 'GPL-3.0-only',
  'LGPL-2.1': 'LGPL-2.1-only',
  'LGPL-3.0': 'LGPL-3.0-only',
  'AGPL-3.0': 'AGPL-3.0-only',
  'Artistic-2': 'Artistic-2.0',
  'CC-BY-3.0': 'CC-BY-3.0',
  'CC-BY-4.0': 'CC-BY-4.0',
  'CC-BY-SA-4.0': 'CC-BY-SA-4.0',
  'Public Domain': 'Unlicense',
  'UNLICENSED': 'UNLICENSED',
  'SEE LICENSE IN LICENSE': 'UNKNOWN',
  'SEE LICENSE IN LICENSE.md': 'UNKNOWN',
  'UNKNOWN': 'UNKNOWN',
  'Custom': 'UNKNOWN',
};

export type LicenseCategory = 'permissive' | 'weak-copyleft' | 'strong-copyleft' | 'unknown' | 'unlicensed';

export interface ParsedLicense {
  original: string;
  normalized: string;
  valid: boolean;
  category: LicenseCategory;
  components: string[];
  isCompound: boolean;
  operator?: 'AND' | 'OR';
}

/**
 * Normalize a license string to standard SPDX identifier
 */
export function normalizeLicense(license: string): string {
  if (!license || typeof license !== 'string') return 'UNKNOWN';
  const trimmed = license.trim();
  if (!trimmed) return 'UNKNOWN';

  // Check aliases first
  const upper = trimmed.toUpperCase();
  for (const [alias, spdx] of Object.entries(LICENSE_ALIASES)) {
    if (alias.toUpperCase() === upper) return spdx;
  }

  // Handle "(MIT OR Apache-2.0)" style
  if (trimmed.startsWith('(') && trimmed.endsWith(')')) {
    return trimmed.slice(1, -1).trim();
  }

  return trimmed;
}

/**
 * Parse a license string into structured form
 */
export function parseLicense(license: string | null | undefined): ParsedLicense {
  if (!license || typeof license !== 'string' || !license.trim()) {
    return {
      original: license ?? '',
      normalized: 'UNKNOWN',
      valid: false,
      category: 'unknown',
      components: [],
      isCompound: false,
    };
  }

  const normalized = normalizeLicense(license);

  // Handle compound expressions
  if (normalized.includes(' OR ')) {
    const parts = normalized.split(' OR ').map(p => p.trim().replace(/[()]/g, ''));
    return {
      original: license,
      normalized,
      valid: parts.every(p => isKnownLicense(p)),
      category: getBestCategory(parts),
      components: parts,
      isCompound: true,
      operator: 'OR',
    };
  }

  if (normalized.includes(' AND ')) {
    const parts = normalized.split(' AND ').map(p => p.trim().replace(/[()]/g, ''));
    return {
      original: license,
      normalized,
      valid: parts.every(p => isKnownLicense(p)),
      category: getMostRestrictiveCategory(parts),
      components: parts,
      isCompound: true,
      operator: 'AND',
    };
  }

  // Handle WITH exception
  const withMatch = normalized.match(/^(.+?)\s+WITH\s+(.+)$/i);
  if (withMatch) {
    const baseLicense = withMatch[1].trim();
    return {
      original: license,
      normalized,
      valid: isKnownLicense(baseLicense),
      category: categorize(baseLicense),
      components: [baseLicense],
      isCompound: false,
    };
  }

  // Simple license
  return {
    original: license,
    normalized,
    valid: isKnownLicense(normalized),
    category: categorize(normalized),
    components: [normalized],
    isCompound: false,
  };
}

/**
 * Check if a license identifier is a known SPDX license
 */
export function isKnownLicense(license: string): boolean {
  const id = normalizeLicense(license);
  return (
    PERMISSIVE_LICENSES.has(id) ||
    COPYLEFT_WEAK_LICENSES.has(id) ||
    COPYLEFT_STRONG_LICENSES.has(id) ||
    id === 'UNLICENSED'
  );
}

/**
 * Categorize a single license identifier
 */
export function categorize(license: string): LicenseCategory {
  const id = normalizeLicense(license);
  if (id === 'UNLICENSED') return 'unlicensed';
  if (id === 'UNKNOWN') return 'unknown';
  if (PERMISSIVE_LICENSES.has(id)) return 'permissive';
  if (COPYLEFT_WEAK_LICENSES.has(id)) return 'weak-copyleft';
  if (COPYLEFT_STRONG_LICENSES.has(id)) return 'strong-copyleft';
  return 'unknown';
}

/**
 * For OR expressions, return the most permissive category (user can choose)
 */
function getBestCategory(licenses: string[]): LicenseCategory {
  const categories = licenses.map(categorize);
  if (categories.includes('permissive')) return 'permissive';
  if (categories.includes('weak-copyleft')) return 'weak-copyleft';
  if (categories.includes('strong-copyleft')) return 'strong-copyleft';
  return 'unknown';
}

/**
 * For AND expressions, return the most restrictive category (all apply)
 */
function getMostRestrictiveCategory(licenses: string[]): LicenseCategory {
  const categories = licenses.map(categorize);
  if (categories.includes('strong-copyleft')) return 'strong-copyleft';
  if (categories.includes('weak-copyleft')) return 'weak-copyleft';
  if (categories.includes('unknown')) return 'unknown';
  return 'permissive';
}

/**
 * Check if a dependency license is compatible with a project license
 *
 * Compatibility rules:
 * - Permissive deps are always compatible with permissive projects
 * - Strong copyleft deps are incompatible with permissive projects
 * - Weak copyleft deps are generally compatible (used as library)
 * - Unknown/UNLICENSED deps are flagged as incompatible
 */
export function isCompatible(
  depLicense: string,
  projectLicense: string,
  allowedLicenses?: string[],
  deniedLicenses?: string[],
): boolean {
  const dep = parseLicense(depLicense);
  const project = parseLicense(projectLicense);

  // If specific allowed list provided, check against it
  if (allowedLicenses && allowedLicenses.length > 0) {
    return dep.components.some(c => matchesPattern(c, allowedLicenses));
  }

  // If specific denied list provided, check against it
  if (deniedLicenses && deniedLicenses.length > 0) {
    return !dep.components.some(c => matchesPattern(c, deniedLicenses));
  }

  // Unknown or unlicensed is always incompatible
  if (dep.category === 'unknown' || dep.category === 'unlicensed') {
    return false;
  }

  // Permissive deps are always compatible
  if (dep.category === 'permissive') return true;

  // Strong copyleft dep with permissive project = incompatible
  if (dep.category === 'strong-copyleft' && project.category === 'permissive') {
    return false;
  }

  // Strong copyleft dep with weak copyleft project = incompatible
  if (dep.category === 'strong-copyleft' && project.category === 'weak-copyleft') {
    return false;
  }

  // Weak copyleft is generally compatible when used as a library
  if (dep.category === 'weak-copyleft') return true;

  return true;
}

/**
 * Check if a license matches any pattern in a list
 * Supports glob patterns like "BSD-*"
 */
export function matchesPattern(license: string, patterns: string[]): boolean {
  const normalized = normalizeLicense(license);
  return patterns.some(pattern => {
    if (pattern.includes('*')) {
      const regex = new RegExp('^' + pattern.replace(/\*/g, '.*') + '$', 'i');
      return regex.test(normalized);
    }
    return normalized.toUpperCase() === pattern.toUpperCase();
  });
}

/**
 * Get all known permissive licenses
 */
export function getPermissiveLicenses(): string[] {
  return [...PERMISSIVE_LICENSES];
}

/**
 * Get all known copyleft licenses
 */
export function getCopyleftLicenses(): string[] {
  return [...COPYLEFT_WEAK_LICENSES, ...COPYLEFT_STRONG_LICENSES];
}

/**
 * Get default allowed license list (commonly used in open source)
 */
export function getDefaultAllowedLicenses(): string[] {
  return [
    'MIT',
    'ISC',
    'BSD-2-Clause',
    'BSD-3-Clause',
    'Apache-2.0',
    'Unlicense',
    'CC0-1.0',
    '0BSD',
    'BlueOak-1.0.0',
    'MIT-0',
    'Zlib',
    'BSL-1.0',
    'PostgreSQL',
    'WTFPL',
    'CC-BY-3.0',
    'CC-BY-4.0',
    'Python-2.0',
  ];
}
