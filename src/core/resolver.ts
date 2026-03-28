/**
 * Dependency Tree Resolver
 *
 * Reads package.json and lock files to build a dependency tree
 * for analysis by the various analyzers.
 */

import * as fs from 'fs';
import * as path from 'path';
import { DependencyNode, DependencyTree, PackageJsonData } from '../types';

export interface ResolverOptions {
  includeDevDependencies?: boolean;
  depth?: number;
  path?: string;
}

/**
 * Resolve the dependency tree from a project directory
 */
export function resolveDependencyTree(options: ResolverOptions = {}): DependencyTree {
  const projectPath = options.path ?? process.cwd();
  const maxDepth = options.depth ?? Infinity;
  const includeDevDeps = options.includeDevDependencies ?? false;

  const pkgJsonPath = path.resolve(projectPath, 'package.json');
  if (!fs.existsSync(pkgJsonPath)) {
    throw new Error(`package.json not found at ${pkgJsonPath}`);
  }

  const pkgJson = readPackageJson(pkgJsonPath);
  const lockData = readLockFile(projectPath);
  const nodeModulesPath = path.resolve(projectPath, 'node_modules');

  const allDeps: Record<string, string> = { ...pkgJson.dependencies };
  if (includeDevDeps) {
    Object.assign(allDeps, pkgJson.devDependencies);
  }

  const directNames = new Set(Object.keys(allDeps));
  const visited = new Map<string, DependencyNode>();

  // Build tree from each direct dependency
  for (const [name, versionRange] of Object.entries(allDeps)) {
    if (!visited.has(name)) {
      const node = resolveNode(
        name,
        versionRange,
        nodeModulesPath,
        lockData,
        directNames,
        visited,
        [pkgJson.name ?? 'root'],
        1,
        maxDepth,
      );
      if (node) {
        visited.set(name, node);
      }
    }
  }

  const directCount = [...visited.values()].filter(n => n.isDirect).length;
  const transitiveCount = visited.size - directCount;

  return {
    root: pkgJson.name ?? 'unknown',
    rootVersion: pkgJson.version ?? '0.0.0',
    rootLicense: pkgJson.license,
    nodes: visited,
    directCount,
    transitiveCount,
    totalCount: visited.size,
  };
}

/**
 * Resolve a single dependency node
 */
function resolveNode(
  name: string,
  versionRange: string,
  nodeModulesPath: string,
  lockData: LockFileData | null,
  directNames: Set<string>,
  visited: Map<string, DependencyNode>,
  parentPath: string[],
  currentDepth: number,
  maxDepth: number,
): DependencyNode | null {
  if (visited.has(name)) {
    return visited.get(name)!;
  }

  const resolvedVersion = resolveVersion(name, versionRange, nodeModulesPath, lockData);
  const license = resolveLicense(name, nodeModulesPath, lockData);

  const node: DependencyNode = {
    name,
    version: resolvedVersion,
    license: license ?? undefined,
    isDirect: directNames.has(name),
    depth: currentDepth,
    path: [...parentPath, name],
    dependencies: [],
  };

  // Mark as visited early to prevent circular references
  visited.set(name, node);

  // Resolve transitive dependencies if within depth limit
  if (currentDepth < maxDepth) {
    const childDeps = resolveChildDependencies(name, nodeModulesPath, lockData);
    for (const [childName, childVersion] of Object.entries(childDeps)) {
      if (!visited.has(childName)) {
        const childNode = resolveNode(
          childName,
          childVersion,
          nodeModulesPath,
          lockData,
          directNames,
          visited,
          node.path,
          currentDepth + 1,
          maxDepth,
        );
        if (childNode) {
          node.dependencies.push(childNode);
        }
      }
    }
  }

  return node;
}

/**
 * Resolve the actual version of a package
 */
function resolveVersion(
  name: string,
  versionRange: string,
  nodeModulesPath: string,
  lockData: LockFileData | null,
): string {
  // Try lock file first
  if (lockData) {
    const lockVersion = getLockFileVersion(lockData, name);
    if (lockVersion) return lockVersion;
  }

  // Try reading from node_modules
  const pkgPath = path.join(nodeModulesPath, name, 'package.json');
  if (fs.existsSync(pkgPath)) {
    try {
      const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf-8'));
      return pkg.version ?? versionRange;
    } catch {
      // ignore parse errors
    }
  }

  // Fall back to version range
  return cleanVersionRange(versionRange);
}

/**
 * Resolve license from installed package or lock file
 */
function resolveLicense(
  name: string,
  nodeModulesPath: string,
  lockData: LockFileData | null,
): string | null {
  // Try reading from node_modules
  const pkgPath = path.join(nodeModulesPath, name, 'package.json');
  if (fs.existsSync(pkgPath)) {
    try {
      const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf-8'));
      if (typeof pkg.license === 'string') return pkg.license;
      if (pkg.license?.type) return pkg.license.type;
      if (Array.isArray(pkg.licenses)) {
        return pkg.licenses.map((l: { type?: string }) => l.type).filter(Boolean).join(' OR ') || null;
      }
    } catch {
      // ignore
    }
  }

  // Try lock file
  if (lockData) {
    return getLockFileLicense(lockData, name);
  }

  return null;
}

/**
 * Get child dependencies for a package
 */
function resolveChildDependencies(
  name: string,
  nodeModulesPath: string,
  lockData: LockFileData | null,
): Record<string, string> {
  // Try reading from node_modules
  const pkgPath = path.join(nodeModulesPath, name, 'package.json');
  if (fs.existsSync(pkgPath)) {
    try {
      const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf-8'));
      return pkg.dependencies ?? {};
    } catch {
      // ignore
    }
  }

  // Try lock file
  if (lockData) {
    return getLockFileChildDeps(lockData, name);
  }

  return {};
}

// ─── Lock File Handling ──────────────────────────────────────

interface LockFileData {
  type: 'npm' | 'yarn' | 'pnpm';
  data: Record<string, unknown>;
}

function readLockFile(projectPath: string): LockFileData | null {
  // Try package-lock.json (npm)
  const npmLockPath = path.resolve(projectPath, 'package-lock.json');
  if (fs.existsSync(npmLockPath)) {
    try {
      const data = JSON.parse(fs.readFileSync(npmLockPath, 'utf-8'));
      return { type: 'npm', data };
    } catch {
      // ignore
    }
  }

  // Try yarn.lock (basic support)
  const yarnLockPath = path.resolve(projectPath, 'yarn.lock');
  if (fs.existsSync(yarnLockPath)) {
    return { type: 'yarn', data: {} }; // Yarn lock parsing is complex; skip for now
  }

  // Try pnpm-lock.yaml (basic support)
  const pnpmLockPath = path.resolve(projectPath, 'pnpm-lock.yaml');
  if (fs.existsSync(pnpmLockPath)) {
    return { type: 'pnpm', data: {} }; // YAML parsing would need a dep; skip for now
  }

  return null;
}

function getLockFileVersion(lockData: LockFileData, name: string): string | null {
  if (lockData.type === 'npm') {
    const packages = lockData.data.packages as Record<string, { version?: string }> | undefined;
    if (packages) {
      // npm v3 lockfile format
      const key = `node_modules/${name}`;
      const entry = packages[key];
      if (entry?.version) return entry.version;
    }

    const dependencies = lockData.data.dependencies as Record<string, { version?: string }> | undefined;
    if (dependencies?.[name]?.version) {
      return dependencies[name].version;
    }
  }
  return null;
}

function getLockFileLicense(lockData: LockFileData, name: string): string | null {
  if (lockData.type === 'npm') {
    const packages = lockData.data.packages as Record<string, { license?: string }> | undefined;
    if (packages) {
      const key = `node_modules/${name}`;
      const entry = packages[key];
      if (entry?.license) return entry.license;
    }
  }
  return null;
}

function getLockFileChildDeps(lockData: LockFileData, name: string): Record<string, string> {
  if (lockData.type === 'npm') {
    const packages = lockData.data.packages as Record<string, { dependencies?: Record<string, string> }> | undefined;
    if (packages) {
      const key = `node_modules/${name}`;
      return packages[key]?.dependencies ?? {};
    }

    const dependencies = lockData.data.dependencies as Record<string, { requires?: Record<string, string> }> | undefined;
    if (dependencies?.[name]?.requires) {
      return dependencies[name].requires!;
    }
  }
  return {};
}

// ─── Helpers ─────────────────────────────────────────────────

export function readPackageJson(filePath: string): PackageJsonData {
  const content = fs.readFileSync(filePath, 'utf-8');
  return JSON.parse(content) as PackageJsonData;
}

function cleanVersionRange(range: string): string {
  return range.replace(/^[\^~>=<]+/, '').split(' ')[0];
}

/**
 * Build a flat list of all dependencies from the tree
 */
export function flattenDependencyTree(tree: DependencyTree): DependencyNode[] {
  return [...tree.nodes.values()];
}

/**
 * Create a dependency tree from package.json data without filesystem access
 * Used primarily for testing
 */
export function createTreeFromData(
  pkgData: PackageJsonData,
  depData: Map<string, { version: string; license?: string; dependencies?: Record<string, string> }>,
  options: { includeDevDependencies?: boolean; depth?: number } = {},
): DependencyTree {
  const maxDepth = options.depth ?? Infinity;
  const includeDevDeps = options.includeDevDependencies ?? false;

  const allDeps: Record<string, string> = { ...pkgData.dependencies };
  if (includeDevDeps) {
    Object.assign(allDeps, pkgData.devDependencies);
  }

  const directNames = new Set(Object.keys(allDeps));
  const visited = new Map<string, DependencyNode>();

  function buildNode(name: string, depth: number, parentPath: string[]): DependencyNode | null {
    if (visited.has(name)) return visited.get(name)!;
    if (depth > maxDepth) return null;

    const info = depData.get(name);
    const node: DependencyNode = {
      name,
      version: info?.version ?? '0.0.0',
      license: info?.license,
      isDirect: directNames.has(name),
      depth,
      path: [...parentPath, name],
      dependencies: [],
    };

    visited.set(name, node);

    if (info?.dependencies && depth < maxDepth) {
      for (const childName of Object.keys(info.dependencies)) {
        if (!visited.has(childName)) {
          const child = buildNode(childName, depth + 1, node.path);
          if (child) node.dependencies.push(child);
        }
      }
    }

    return node;
  }

  for (const name of Object.keys(allDeps)) {
    buildNode(name, 1, [pkgData.name ?? 'root']);
  }

  const directCount = [...visited.values()].filter(n => n.isDirect).length;
  return {
    root: pkgData.name ?? 'unknown',
    rootVersion: pkgData.version ?? '0.0.0',
    rootLicense: pkgData.license,
    nodes: visited,
    directCount,
    transitiveCount: visited.size - directCount,
    totalCount: visited.size,
  };
}
