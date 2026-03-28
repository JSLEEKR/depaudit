import { describe, it, expect } from 'vitest';
import { createTreeFromData, flattenDependencyTree, readPackageJson } from '../../src/core/resolver';
import { PackageJsonData } from '../../src/types';
import * as fs from 'fs';
import * as path from 'path';

describe('Resolver', () => {
  describe('createTreeFromData', () => {
    it('should create tree from package data', () => {
      const pkgData: PackageJsonData = {
        name: 'my-project',
        version: '1.0.0',
        license: 'MIT',
        dependencies: {
          'lodash': '^4.17.21',
          'express': '^4.18.0',
        },
      };

      const depData = new Map([
        ['lodash', { version: '4.17.21', license: 'MIT' }],
        ['express', { version: '4.18.2', license: 'MIT' }],
      ]);

      const tree = createTreeFromData(pkgData, depData);
      expect(tree.root).toBe('my-project');
      expect(tree.rootVersion).toBe('1.0.0');
      expect(tree.rootLicense).toBe('MIT');
      expect(tree.totalCount).toBe(2);
      expect(tree.directCount).toBe(2);
      expect(tree.transitiveCount).toBe(0);
    });

    it('should handle transitive dependencies', () => {
      const pkgData: PackageJsonData = {
        name: 'project',
        version: '1.0.0',
        dependencies: { 'a': '^1.0.0' },
      };

      const depData = new Map([
        ['a', { version: '1.0.0', license: 'MIT', dependencies: { 'b': '^1.0.0' } }],
        ['b', { version: '1.0.0', license: 'ISC' }],
      ]);

      const tree = createTreeFromData(pkgData, depData);
      expect(tree.directCount).toBe(1);
      expect(tree.transitiveCount).toBe(1);
      expect(tree.totalCount).toBe(2);
    });

    it('should handle depth limit', () => {
      const pkgData: PackageJsonData = {
        name: 'project',
        version: '1.0.0',
        dependencies: { 'a': '^1.0.0' },
      };

      const depData = new Map([
        ['a', { version: '1.0.0', dependencies: { 'b': '^1.0.0' } }],
        ['b', { version: '1.0.0', dependencies: { 'c': '^1.0.0' } }],
        ['c', { version: '1.0.0' }],
      ]);

      const tree = createTreeFromData(pkgData, depData, { depth: 1 });
      expect(tree.totalCount).toBe(1); // only 'a'
    });

    it('should handle circular dependencies', () => {
      const pkgData: PackageJsonData = {
        name: 'project',
        version: '1.0.0',
        dependencies: { 'a': '^1.0.0' },
      };

      const depData = new Map([
        ['a', { version: '1.0.0', dependencies: { 'b': '^1.0.0' } }],
        ['b', { version: '1.0.0', dependencies: { 'a': '^1.0.0' } }], // circular
      ]);

      const tree = createTreeFromData(pkgData, depData);
      expect(tree.totalCount).toBe(2); // a and b, no infinite loop
    });

    it('should include dev dependencies when option set', () => {
      const pkgData: PackageJsonData = {
        name: 'project',
        version: '1.0.0',
        dependencies: { 'a': '^1.0.0' },
        devDependencies: { 'b': '^1.0.0' },
      };

      const depData = new Map([
        ['a', { version: '1.0.0', license: 'MIT' }],
        ['b', { version: '1.0.0', license: 'MIT' }],
      ]);

      const treeWithDev = createTreeFromData(pkgData, depData, { includeDevDependencies: true });
      expect(treeWithDev.totalCount).toBe(2);

      const treeWithoutDev = createTreeFromData(pkgData, depData, { includeDevDependencies: false });
      expect(treeWithoutDev.totalCount).toBe(1);
    });

    it('should handle empty dependencies', () => {
      const pkgData: PackageJsonData = {
        name: 'empty',
        version: '1.0.0',
        dependencies: {},
      };

      const tree = createTreeFromData(pkgData, new Map());
      expect(tree.totalCount).toBe(0);
      expect(tree.directCount).toBe(0);
    });

    it('should set correct depth values', () => {
      const pkgData: PackageJsonData = {
        name: 'project',
        version: '1.0.0',
        dependencies: { 'a': '^1.0.0' },
      };

      const depData = new Map([
        ['a', { version: '1.0.0', dependencies: { 'b': '^1.0.0' } }],
        ['b', { version: '1.0.0', dependencies: { 'c': '^1.0.0' } }],
        ['c', { version: '1.0.0' }],
      ]);

      const tree = createTreeFromData(pkgData, depData);
      expect(tree.nodes.get('a')?.depth).toBe(1);
      expect(tree.nodes.get('b')?.depth).toBe(2);
      expect(tree.nodes.get('c')?.depth).toBe(3);
    });

    it('should set correct paths', () => {
      const pkgData: PackageJsonData = {
        name: 'project',
        version: '1.0.0',
        dependencies: { 'a': '^1.0.0' },
      };

      const depData = new Map([
        ['a', { version: '1.0.0', dependencies: { 'b': '^1.0.0' } }],
        ['b', { version: '1.0.0' }],
      ]);

      const tree = createTreeFromData(pkgData, depData);
      expect(tree.nodes.get('a')?.path).toEqual(['project', 'a']);
      expect(tree.nodes.get('b')?.path).toEqual(['project', 'a', 'b']);
    });

    it('should mark direct vs transitive', () => {
      const pkgData: PackageJsonData = {
        name: 'project',
        version: '1.0.0',
        dependencies: { 'a': '^1.0.0' },
      };

      const depData = new Map([
        ['a', { version: '1.0.0', dependencies: { 'b': '^1.0.0' } }],
        ['b', { version: '1.0.0' }],
      ]);

      const tree = createTreeFromData(pkgData, depData);
      expect(tree.nodes.get('a')?.isDirect).toBe(true);
      expect(tree.nodes.get('b')?.isDirect).toBe(false);
    });

    it('should preserve license info', () => {
      const pkgData: PackageJsonData = {
        name: 'project',
        version: '1.0.0',
        dependencies: { 'a': '^1.0.0' },
      };

      const depData = new Map([
        ['a', { version: '1.0.0', license: 'Apache-2.0' }],
      ]);

      const tree = createTreeFromData(pkgData, depData);
      expect(tree.nodes.get('a')?.license).toBe('Apache-2.0');
    });

    it('should handle missing dep data gracefully', () => {
      const pkgData: PackageJsonData = {
        name: 'project',
        version: '1.0.0',
        dependencies: { 'missing': '^1.0.0' },
      };

      const tree = createTreeFromData(pkgData, new Map());
      expect(tree.totalCount).toBe(1);
      expect(tree.nodes.get('missing')?.version).toBe('0.0.0');
    });

    it('should use default name and version', () => {
      const pkgData: PackageJsonData = { dependencies: { 'a': '^1.0.0' } };
      const depData = new Map([['a', { version: '1.0.0' }]]);

      const tree = createTreeFromData(pkgData, depData);
      expect(tree.root).toBe('unknown');
      expect(tree.rootVersion).toBe('0.0.0');
    });

    it('should handle deep dependency chains', () => {
      const pkgData: PackageJsonData = {
        name: 'project',
        version: '1.0.0',
        dependencies: { 'd0': '^1.0.0' },
      };

      const depData = new Map<string, { version: string; dependencies?: Record<string, string> }>();
      for (let i = 0; i < 10; i++) {
        const next = i < 9 ? { [`d${i + 1}`]: '^1.0.0' } : undefined;
        depData.set(`d${i}`, { version: '1.0.0', dependencies: next });
      }

      const tree = createTreeFromData(pkgData, depData);
      expect(tree.totalCount).toBe(10);
    });

    it('should handle multiple direct dependencies', () => {
      const pkgData: PackageJsonData = {
        name: 'project',
        version: '1.0.0',
        dependencies: {
          'a': '^1.0.0',
          'b': '^2.0.0',
          'c': '^3.0.0',
        },
      };

      const depData = new Map([
        ['a', { version: '1.0.0' }],
        ['b', { version: '2.0.0' }],
        ['c', { version: '3.0.0' }],
      ]);

      const tree = createTreeFromData(pkgData, depData);
      expect(tree.directCount).toBe(3);
      expect(tree.totalCount).toBe(3);
    });
  });

  describe('flattenDependencyTree', () => {
    it('should return flat list of all nodes', () => {
      const pkgData: PackageJsonData = {
        name: 'project',
        version: '1.0.0',
        dependencies: { 'a': '^1.0.0' },
      };

      const depData = new Map([
        ['a', { version: '1.0.0', dependencies: { 'b': '^1.0.0' } }],
        ['b', { version: '1.0.0' }],
      ]);

      const tree = createTreeFromData(pkgData, depData);
      const flat = flattenDependencyTree(tree);
      expect(flat).toHaveLength(2);
      expect(flat.map(n => n.name)).toContain('a');
      expect(flat.map(n => n.name)).toContain('b');
    });

    it('should return empty for empty tree', () => {
      const pkgData: PackageJsonData = { name: 'empty', version: '1.0.0', dependencies: {} };
      const tree = createTreeFromData(pkgData, new Map());
      expect(flattenDependencyTree(tree)).toHaveLength(0);
    });
  });
});
