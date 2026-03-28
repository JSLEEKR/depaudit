import { describe, it, expect } from 'vitest';
import {
  analyzeLicenses,
  createLicenseReport,
  getLicenseDistribution,
  getNonCompliantByLicense,
} from '../../src/analyzers/license';
import { createTreeFromData } from '../../src/core/resolver';
import { DependencyTree, LicenseDetail, PackageJsonData } from '../../src/types';

function makeTree(deps: Array<{ name: string; version: string; license?: string; isDirect?: boolean }>): DependencyTree {
  const pkgData: PackageJsonData = {
    name: 'test-project',
    version: '1.0.0',
    license: 'MIT',
    dependencies: {},
  };
  const depData = new Map<string, { version: string; license?: string }>();

  for (const dep of deps) {
    pkgData.dependencies![dep.name] = `^${dep.version}`;
    depData.set(dep.name, { version: dep.version, license: dep.license });
  }

  return createTreeFromData(pkgData, depData);
}

describe('License Analyzer', () => {
  describe('analyzeLicenses', () => {
    it('should analyze all MIT dependencies as compliant', async () => {
      const tree = makeTree([
        { name: 'pkg-a', version: '1.0.0', license: 'MIT' },
        { name: 'pkg-b', version: '2.0.0', license: 'MIT' },
      ]);

      const report = await analyzeLicenses(tree, { projectLicense: 'MIT' });
      expect(report.compliant).toBe(2);
      expect(report.nonCompliant).toBe(0);
      expect(report.unknown).toBe(0);
    });

    it('should flag GPL dependencies in MIT project', async () => {
      const tree = makeTree([
        { name: 'pkg-a', version: '1.0.0', license: 'MIT' },
        { name: 'pkg-b', version: '1.0.0', license: 'GPL-3.0-only' },
      ]);

      const report = await analyzeLicenses(tree, { projectLicense: 'MIT' });
      expect(report.nonCompliant).toBe(1);
    });

    it('should flag unknown licenses', async () => {
      const tree = makeTree([
        { name: 'pkg-a', version: '1.0.0', license: undefined },
      ]);

      const report = await analyzeLicenses(tree);
      expect(report.unknown).toBeGreaterThanOrEqual(1);
    });

    it('should handle mixed licenses', async () => {
      const tree = makeTree([
        { name: 'pkg-a', version: '1.0.0', license: 'MIT' },
        { name: 'pkg-b', version: '1.0.0', license: 'ISC' },
        { name: 'pkg-c', version: '1.0.0', license: 'GPL-3.0-only' },
        { name: 'pkg-d', version: '1.0.0', license: undefined },
      ]);

      const report = await analyzeLicenses(tree, { projectLicense: 'MIT' });
      expect(report.compliant).toBe(2);
      expect(report.nonCompliant).toBe(1);
      expect(report.details).toHaveLength(4);
    });

    it('should respect allowed licenses policy', async () => {
      const tree = makeTree([
        { name: 'pkg-a', version: '1.0.0', license: 'MIT' },
        { name: 'pkg-b', version: '1.0.0', license: 'Apache-2.0' },
      ]);

      const report = await analyzeLicenses(tree, {
        projectLicense: 'MIT',
        policy: { allowedLicenses: ['MIT'] },
      });
      expect(report.nonCompliant).toBe(1); // Apache-2.0 not in allowed
    });

    it('should respect denied licenses policy', async () => {
      const tree = makeTree([
        { name: 'pkg-a', version: '1.0.0', license: 'MIT' },
        { name: 'pkg-b', version: '1.0.0', license: 'AGPL-3.0-only' },
      ]);

      const report = await analyzeLicenses(tree, {
        projectLicense: 'MIT',
        policy: { deniedLicenses: ['AGPL-3.0-only'] },
      });
      expect(report.nonCompliant).toBe(1);
    });

    it('should track dependency paths', async () => {
      const tree = makeTree([
        { name: 'pkg-a', version: '1.0.0', license: 'MIT' },
      ]);

      const report = await analyzeLicenses(tree);
      expect(report.details[0].path).toContain('pkg-a');
    });

    it('should mark direct dependencies', async () => {
      const tree = makeTree([
        { name: 'pkg-a', version: '1.0.0', license: 'MIT' },
      ]);

      const report = await analyzeLicenses(tree);
      expect(report.details[0].isDirect).toBe(true);
    });

    it('should handle empty tree', async () => {
      const pkgData: PackageJsonData = { name: 'empty', version: '1.0.0', license: 'MIT', dependencies: {} };
      const tree = createTreeFromData(pkgData, new Map());

      const report = await analyzeLicenses(tree);
      expect(report.compliant).toBe(0);
      expect(report.nonCompliant).toBe(0);
      expect(report.unknown).toBe(0);
    });

    it('should allow weak copyleft as library', async () => {
      const tree = makeTree([
        { name: 'pkg-a', version: '1.0.0', license: 'LGPL-2.1-only' },
      ]);

      const report = await analyzeLicenses(tree, { projectLicense: 'MIT' });
      expect(report.compliant).toBe(1); // LGPL is OK as library dep
    });
  });

  describe('createLicenseReport', () => {
    it('should correctly count from details', () => {
      const details: LicenseDetail[] = [
        { package: 'a', version: '1', license: 'MIT', spdxValid: true, compatible: true, isDirect: true, path: [] },
        { package: 'b', version: '1', license: 'GPL-3.0-only', spdxValid: true, compatible: false, isDirect: true, path: [] },
        { package: 'c', version: '1', license: 'UNKNOWN', spdxValid: false, compatible: true, isDirect: false, path: [] },
      ];

      const report = createLicenseReport(details);
      expect(report.compliant).toBe(1);
      expect(report.nonCompliant).toBe(1);
      expect(report.unknown).toBe(1);
    });
  });

  describe('getLicenseDistribution', () => {
    it('should count licenses', () => {
      const details: LicenseDetail[] = [
        { package: 'a', version: '1', license: 'MIT', spdxValid: true, compatible: true, isDirect: true, path: [] },
        { package: 'b', version: '1', license: 'MIT', spdxValid: true, compatible: true, isDirect: true, path: [] },
        { package: 'c', version: '1', license: 'ISC', spdxValid: true, compatible: true, isDirect: true, path: [] },
      ];
      const report = createLicenseReport(details);
      const dist = getLicenseDistribution(report);

      expect(dist.get('MIT')).toBe(2);
      expect(dist.get('ISC')).toBe(1);
    });
  });

  describe('getNonCompliantByLicense', () => {
    it('should group non-compliant by license', () => {
      const details: LicenseDetail[] = [
        { package: 'a', version: '1.0.0', license: 'GPL-3.0-only', spdxValid: true, compatible: false, isDirect: true, path: [] },
        { package: 'b', version: '2.0.0', license: 'GPL-3.0-only', spdxValid: true, compatible: false, isDirect: true, path: [] },
        { package: 'c', version: '1.0.0', license: 'AGPL-3.0-only', spdxValid: true, compatible: false, isDirect: true, path: [] },
      ];
      const report = createLicenseReport(details);
      const groups = getNonCompliantByLicense(report);

      expect(groups.get('GPL-3.0-only')).toHaveLength(2);
      expect(groups.get('AGPL-3.0-only')).toHaveLength(1);
    });

    it('should return empty map when all compliant', () => {
      const details: LicenseDetail[] = [
        { package: 'a', version: '1', license: 'MIT', spdxValid: true, compatible: true, isDirect: true, path: [] },
      ];
      const report = createLicenseReport(details);
      const groups = getNonCompliantByLicense(report);
      expect(groups.size).toBe(0);
    });
  });
});
