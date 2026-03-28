import { describe, it, expect } from 'vitest';
import { parseArgs } from '../../src/cli';

describe('CLI', () => {
  describe('parseArgs', () => {
    it('should default to audit command', () => {
      const args = parseArgs([]);
      expect(args.command).toBe('audit');
    });

    it('should parse license command', () => {
      const args = parseArgs(['license']);
      expect(args.command).toBe('license');
    });

    it('should parse security command', () => {
      const args = parseArgs(['security']);
      expect(args.command).toBe('security');
    });

    it('should parse health command', () => {
      const args = parseArgs(['health']);
      expect(args.command).toBe('health');
    });

    it('should parse init command', () => {
      const args = parseArgs(['init']);
      expect(args.command).toBe('init');
    });

    it('should parse --format option', () => {
      const args = parseArgs(['--format', 'json']);
      expect(args.format).toBe('json');
    });

    it('should parse --format sarif', () => {
      const args = parseArgs(['--format', 'sarif']);
      expect(args.format).toBe('sarif');
    });

    it('should default format to text', () => {
      const args = parseArgs([]);
      expect(args.format).toBe('text');
    });

    it('should parse --fail-on option', () => {
      const args = parseArgs(['--fail-on', 'high']);
      expect(args.failOn).toBe('high');
    });

    it('should parse --fail-on critical', () => {
      const args = parseArgs(['--fail-on', 'critical']);
      expect(args.failOn).toBe('critical');
    });

    it('should parse --depth option', () => {
      const args = parseArgs(['--depth', '3']);
      expect(args.depth).toBe(3);
    });

    it('should parse --cache-ttl option (converts to ms)', () => {
      const args = parseArgs(['--cache-ttl', '7200']);
      expect(args.cacheTtl).toBe(7200000);
    });

    it('should parse --policy option', () => {
      const args = parseArgs(['--policy', 'custom.json']);
      expect(args.policy).toBe('custom.json');
    });

    it('should parse --offline flag', () => {
      const args = parseArgs(['--offline']);
      expect(args.offline).toBe(true);
    });

    it('should default offline to false', () => {
      const args = parseArgs([]);
      expect(args.offline).toBe(false);
    });

    it('should parse --dev flag', () => {
      const args = parseArgs(['--dev']);
      expect(args.devDeps).toBe(true);
    });

    it('should default devDeps to false', () => {
      const args = parseArgs([]);
      expect(args.devDeps).toBe(false);
    });

    it('should parse --quiet flag', () => {
      const args = parseArgs(['--quiet']);
      expect(args.quiet).toBe(true);
    });

    it('should parse -q shorthand', () => {
      const args = parseArgs(['-q']);
      expect(args.quiet).toBe(true);
    });

    it('should parse --path option', () => {
      const args = parseArgs(['--path', '/some/dir']);
      expect(args.path).toBe('/some/dir');
    });

    it('should parse -h flag', () => {
      const args = parseArgs(['-h']);
      expect(args.help).toBe(true);
    });

    it('should parse --help flag', () => {
      const args = parseArgs(['--help']);
      expect(args.help).toBe(true);
    });

    it('should parse -v flag', () => {
      const args = parseArgs(['-v']);
      expect(args.version).toBe(true);
    });

    it('should parse --version flag', () => {
      const args = parseArgs(['--version']);
      expect(args.version).toBe(true);
    });

    it('should handle command with options', () => {
      const args = parseArgs(['audit', '--format', 'json', '--fail-on', 'high', '--dev']);
      expect(args.command).toBe('audit');
      expect(args.format).toBe('json');
      expect(args.failOn).toBe('high');
      expect(args.devDeps).toBe(true);
    });

    it('should ignore unknown flags', () => {
      const args = parseArgs(['--unknown-flag']);
      expect(args.command).toBe('audit');
    });

    it('should ignore unknown positional args', () => {
      const args = parseArgs(['unknown-command']);
      expect(args.command).toBe('audit');
    });

    it('should handle multiple options together', () => {
      const args = parseArgs([
        'security',
        '--format', 'sarif',
        '--offline',
        '--quiet',
        '--depth', '5',
      ]);
      expect(args.command).toBe('security');
      expect(args.format).toBe('sarif');
      expect(args.offline).toBe(true);
      expect(args.quiet).toBe(true);
      expect(args.depth).toBe(5);
    });

    it('should handle empty argv', () => {
      const args = parseArgs([]);
      expect(args.command).toBe('audit');
      expect(args.help).toBe(false);
      expect(args.version).toBe(false);
    });
  });
});
