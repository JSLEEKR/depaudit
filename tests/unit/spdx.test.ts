import { describe, it, expect } from 'vitest';
import {
  normalizeLicense,
  parseLicense,
  isKnownLicense,
  categorize,
  isCompatible,
  matchesPattern,
  getPermissiveLicenses,
  getCopyleftLicenses,
  getDefaultAllowedLicenses,
} from '../../src/utils/spdx';

describe('SPDX Utils', () => {
  describe('normalizeLicense', () => {
    it('should return UNKNOWN for null/undefined/empty', () => {
      expect(normalizeLicense('')).toBe('UNKNOWN');
      expect(normalizeLicense(null as any)).toBe('UNKNOWN');
      expect(normalizeLicense(undefined as any)).toBe('UNKNOWN');
    });

    it('should normalize common aliases', () => {
      expect(normalizeLicense('MIT')).toBe('MIT');
      expect(normalizeLicense('ISC')).toBe('ISC');
      expect(normalizeLicense('Apache 2.0')).toBe('Apache-2.0');
      expect(normalizeLicense('Apache-2')).toBe('Apache-2.0');
      expect(normalizeLicense('Apache2')).toBe('Apache-2.0');
      expect(normalizeLicense('Apache License 2.0')).toBe('Apache-2.0');
      expect(normalizeLicense('GPLv2')).toBe('GPL-2.0-only');
      expect(normalizeLicense('GPLv3')).toBe('GPL-3.0-only');
    });

    it('should handle BSD aliases', () => {
      expect(normalizeLicense('BSD')).toBe('BSD-2-Clause');
      expect(normalizeLicense('BSD-2')).toBe('BSD-2-Clause');
      expect(normalizeLicense('BSD-3')).toBe('BSD-3-Clause');
    });

    it('should strip parentheses', () => {
      expect(normalizeLicense('(MIT OR Apache-2.0)')).toBe('MIT OR Apache-2.0');
    });

    it('should handle UNLICENSED', () => {
      expect(normalizeLicense('UNLICENSED')).toBe('UNLICENSED');
    });

    it('should handle unknown license text', () => {
      expect(normalizeLicense('SEE LICENSE IN LICENSE')).toBe('UNKNOWN');
      expect(normalizeLicense('Custom')).toBe('UNKNOWN');
    });

    it('should preserve unknown SPDX identifiers', () => {
      expect(normalizeLicense('SomeWeirdLicense')).toBe('SomeWeirdLicense');
    });

    it('should handle whitespace', () => {
      expect(normalizeLicense('  MIT  ')).toBe('MIT');
    });
  });

  describe('parseLicense', () => {
    it('should parse simple licenses', () => {
      const result = parseLicense('MIT');
      expect(result.normalized).toBe('MIT');
      expect(result.valid).toBe(true);
      expect(result.category).toBe('permissive');
      expect(result.isCompound).toBe(false);
      expect(result.components).toEqual(['MIT']);
    });

    it('should parse OR expressions', () => {
      const result = parseLicense('MIT OR Apache-2.0');
      expect(result.isCompound).toBe(true);
      expect(result.operator).toBe('OR');
      expect(result.components).toEqual(['MIT', 'Apache-2.0']);
      expect(result.category).toBe('permissive');
      expect(result.valid).toBe(true);
    });

    it('should parse AND expressions', () => {
      const result = parseLicense('MIT AND Apache-2.0');
      expect(result.isCompound).toBe(true);
      expect(result.operator).toBe('AND');
      expect(result.components).toEqual(['MIT', 'Apache-2.0']);
      expect(result.category).toBe('permissive');
    });

    it('should parse WITH exceptions', () => {
      const result = parseLicense('Apache-2.0 WITH LLVM-exception');
      expect(result.isCompound).toBe(false);
      expect(result.components).toEqual(['Apache-2.0']);
      expect(result.category).toBe('permissive');
    });

    it('should handle null/undefined', () => {
      const result = parseLicense(null);
      expect(result.valid).toBe(false);
      expect(result.category).toBe('unknown');
      expect(result.normalized).toBe('UNKNOWN');
    });

    it('should handle empty string', () => {
      const result = parseLicense('');
      expect(result.valid).toBe(false);
      expect(result.category).toBe('unknown');
    });

    it('should identify strong copyleft', () => {
      const result = parseLicense('GPL-3.0-only');
      expect(result.category).toBe('strong-copyleft');
      expect(result.valid).toBe(true);
    });

    it('should identify weak copyleft', () => {
      const result = parseLicense('LGPL-2.1-only');
      expect(result.category).toBe('weak-copyleft');
      expect(result.valid).toBe(true);
    });

    it('should pick best category for OR expressions', () => {
      const result = parseLicense('GPL-3.0-only OR MIT');
      expect(result.category).toBe('permissive'); // user can choose MIT
    });

    it('should pick most restrictive for AND expressions', () => {
      const result = parseLicense('GPL-3.0-only AND MIT');
      expect(result.category).toBe('strong-copyleft'); // both apply
    });

    it('should handle parenthesized compound', () => {
      const result = parseLicense('(MIT OR ISC)');
      expect(result.isCompound).toBe(true);
      expect(result.components).toHaveLength(2);
    });
  });

  describe('isKnownLicense', () => {
    it('should recognize permissive licenses', () => {
      expect(isKnownLicense('MIT')).toBe(true);
      expect(isKnownLicense('ISC')).toBe(true);
      expect(isKnownLicense('Apache-2.0')).toBe(true);
      expect(isKnownLicense('BSD-2-Clause')).toBe(true);
      expect(isKnownLicense('BSD-3-Clause')).toBe(true);
      expect(isKnownLicense('Unlicense')).toBe(true);
      expect(isKnownLicense('0BSD')).toBe(true);
      expect(isKnownLicense('Zlib')).toBe(true);
    });

    it('should recognize copyleft licenses', () => {
      expect(isKnownLicense('GPL-2.0-only')).toBe(true);
      expect(isKnownLicense('GPL-3.0-only')).toBe(true);
      expect(isKnownLicense('AGPL-3.0-only')).toBe(true);
      expect(isKnownLicense('LGPL-2.1-only')).toBe(true);
      expect(isKnownLicense('MPL-2.0')).toBe(true);
    });

    it('should not recognize unknown licenses', () => {
      expect(isKnownLicense('FooLicense')).toBe(false);
      expect(isKnownLicense('UNKNOWN')).toBe(false);
    });

    it('should recognize UNLICENSED', () => {
      expect(isKnownLicense('UNLICENSED')).toBe(true);
    });
  });

  describe('categorize', () => {
    it('should categorize permissive licenses', () => {
      expect(categorize('MIT')).toBe('permissive');
      expect(categorize('Apache-2.0')).toBe('permissive');
      expect(categorize('ISC')).toBe('permissive');
    });

    it('should categorize weak copyleft', () => {
      expect(categorize('LGPL-2.1-only')).toBe('weak-copyleft');
      expect(categorize('MPL-2.0')).toBe('weak-copyleft');
      expect(categorize('EPL-2.0')).toBe('weak-copyleft');
    });

    it('should categorize strong copyleft', () => {
      expect(categorize('GPL-3.0-only')).toBe('strong-copyleft');
      expect(categorize('AGPL-3.0-only')).toBe('strong-copyleft');
    });

    it('should return unknown for unknown licenses', () => {
      expect(categorize('FooBar')).toBe('unknown');
      expect(categorize('UNKNOWN')).toBe('unknown');
    });

    it('should return unlicensed for UNLICENSED', () => {
      expect(categorize('UNLICENSED')).toBe('unlicensed');
    });
  });

  describe('isCompatible', () => {
    it('should allow permissive deps with permissive projects', () => {
      expect(isCompatible('MIT', 'MIT')).toBe(true);
      expect(isCompatible('ISC', 'MIT')).toBe(true);
      expect(isCompatible('Apache-2.0', 'MIT')).toBe(true);
      expect(isCompatible('BSD-3-Clause', 'Apache-2.0')).toBe(true);
    });

    it('should reject strong copyleft deps with permissive projects', () => {
      expect(isCompatible('GPL-3.0-only', 'MIT')).toBe(false);
      expect(isCompatible('AGPL-3.0-only', 'MIT')).toBe(false);
    });

    it('should reject strong copyleft deps with weak copyleft projects', () => {
      expect(isCompatible('GPL-3.0-only', 'LGPL-2.1-only')).toBe(false);
    });

    it('should allow weak copyleft deps (library usage)', () => {
      expect(isCompatible('LGPL-2.1-only', 'MIT')).toBe(true);
      expect(isCompatible('MPL-2.0', 'MIT')).toBe(true);
    });

    it('should reject unknown licenses', () => {
      expect(isCompatible('UNKNOWN', 'MIT')).toBe(false);
      expect(isCompatible('', 'MIT')).toBe(false);
    });

    it('should reject unlicensed', () => {
      expect(isCompatible('UNLICENSED', 'MIT')).toBe(false);
    });

    it('should check against allowed list', () => {
      expect(isCompatible('MIT', 'MIT', ['MIT', 'ISC'])).toBe(true);
      expect(isCompatible('Apache-2.0', 'MIT', ['MIT', 'ISC'])).toBe(false);
    });

    it('should check against denied list', () => {
      expect(isCompatible('MIT', 'MIT', undefined, ['GPL-3.0-only'])).toBe(true);
      expect(isCompatible('GPL-3.0-only', 'MIT', undefined, ['GPL-3.0-only'])).toBe(false);
    });

    it('should handle aliases in compatibility check', () => {
      expect(isCompatible('Apache 2.0', 'MIT')).toBe(true);
      expect(isCompatible('GPLv3', 'MIT')).toBe(false);
    });
  });

  describe('matchesPattern', () => {
    it('should match exact licenses', () => {
      expect(matchesPattern('MIT', ['MIT'])).toBe(true);
      expect(matchesPattern('MIT', ['ISC'])).toBe(false);
    });

    it('should match glob patterns', () => {
      expect(matchesPattern('BSD-2-Clause', ['BSD-*'])).toBe(true);
      expect(matchesPattern('BSD-3-Clause', ['BSD-*'])).toBe(true);
      expect(matchesPattern('MIT', ['BSD-*'])).toBe(false);
    });

    it('should be case insensitive', () => {
      expect(matchesPattern('mit', ['MIT'])).toBe(true);
      expect(matchesPattern('MIT', ['mit'])).toBe(true);
    });

    it('should match any pattern in list', () => {
      expect(matchesPattern('MIT', ['ISC', 'MIT', 'Apache-2.0'])).toBe(true);
      expect(matchesPattern('GPL-3.0-only', ['MIT', 'ISC'])).toBe(false);
    });
  });

  describe('getPermissiveLicenses', () => {
    it('should return a non-empty list', () => {
      const licenses = getPermissiveLicenses();
      expect(licenses.length).toBeGreaterThan(0);
      expect(licenses).toContain('MIT');
      expect(licenses).toContain('ISC');
      expect(licenses).toContain('Apache-2.0');
    });
  });

  describe('getCopyleftLicenses', () => {
    it('should return both weak and strong copyleft', () => {
      const licenses = getCopyleftLicenses();
      expect(licenses.length).toBeGreaterThan(0);
      expect(licenses).toContain('GPL-3.0-only');
      expect(licenses).toContain('LGPL-2.1-only');
      expect(licenses).toContain('MPL-2.0');
    });
  });

  describe('getDefaultAllowedLicenses', () => {
    it('should return common permissive licenses', () => {
      const defaults = getDefaultAllowedLicenses();
      expect(defaults).toContain('MIT');
      expect(defaults).toContain('ISC');
      expect(defaults).toContain('Apache-2.0');
      expect(defaults.length).toBeGreaterThan(10);
    });
  });
});
