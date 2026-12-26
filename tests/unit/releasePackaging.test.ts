import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = process.cwd();

function readZipEntries(zipPath: string): string[] {
  const script = `
import json, sys, zipfile
with zipfile.ZipFile(sys.argv[1], 'r') as zf:
    print(json.dumps(zf.namelist()))
`;
  return JSON.parse(execFileSync('python3', ['-c', script, zipPath], { encoding: 'utf-8' })) as string[];
}

function readZipFile(zipPath: string, entry: string): string {
  const script = `
import sys, zipfile
with zipfile.ZipFile(sys.argv[1], 'r') as zf:
    print(zf.read(sys.argv[2]).decode('utf-8'))
`;
  return execFileSync('python3', ['-c', script, zipPath, entry], { encoding: 'utf-8' });
}

describe('Phase H: Release & Beta Packaging Integrity', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf-8')) as {
    version: string;
  };

  it('uses a store-valid numeric semver >= 1.1.0 documented in CHANGELOG.md', () => {
    expect(pkg.version).toMatch(/^\d+\.\d+\.\d+$/);
    const [major, minor] = pkg.version.split('.').map(Number);
    expect(major! > 1 || (major === 1 && minor! >= 1)).toBe(true);

    const changelog = fs.readFileSync(path.join(ROOT, 'CHANGELOG.md'), 'utf-8');
    expect(changelog).toContain(`## [${pkg.version}]`);
  });

  it('includes matching Limited Use privacy policy, beta playbook, and wrong-save issue template', () => {
    const privacyMd = fs.readFileSync(path.join(ROOT, 'PRIVACY.md'), 'utf-8');
    const privacyAstro = fs.readFileSync(path.join(ROOT, 'website/src/pages/privacy.astro'), 'utf-8');
    expect(privacyMd).toContain('Google API Services User Data Policy');
    expect(privacyMd).toContain('Limited Use');
    expect(privacyAstro).toContain('Google API Services User Data Policy');
    expect(privacyAstro).toContain('Limited Use');

    const playbookPath = path.join(ROOT, 'docs/BETA_PLAYBOOK_PHASE_H.md');
    expect(fs.existsSync(playbookPath)).toBe(true);
    const playbook = fs.readFileSync(playbookPath, 'utf-8');
    expect(playbook).toMatch(/10.*20/);
    expect(playbook).toMatch(/two weeks|2 weeks/i);

    const templatePath = path.join(ROOT, '.github/ISSUE_TEMPLATE/wrong-save-report.yml');
    expect(fs.existsSync(templatePath)).toBe(true);
  });

  it('produces verified, secret-free store zips + Firefox source archive with matching SHA256SUMS', () => {
    const releaseDir = path.join(ROOT, 'release', `v${pkg.version}`);
    if (!fs.existsSync(releaseDir) && process.env.REQUIRE_RELEASE_ARCHIVES !== '1') {
      // Fresh checkout before `npm run release:pack`; CI verifies archives explicitly via REQUIRE_RELEASE_ARCHIVES=1
      return;
    }
    const chromeZip = path.join(releaseDir, `formundo-${pkg.version}-chrome.zip`);
    const edgeZip = path.join(releaseDir, `formundo-${pkg.version}-edge.zip`);
    const firefoxZip = path.join(releaseDir, `formundo-${pkg.version}-firefox.zip`);
    const firefoxSourceZip = path.join(releaseDir, `formundo-${pkg.version}-firefox-source.zip`);
    const sumsPath = path.join(releaseDir, 'SHA256SUMS.txt');

    for (const fp of [chromeZip, edgeZip, firefoxZip, firefoxSourceZip, sumsPath]) {
      expect(fs.existsSync(fp), `Missing release artifact: ${fp}`).toBe(true);
    }

    // Verify Chrome/Edge manifests strip key and never request tabs/downloads
    for (const zip of [chromeZip, edgeZip]) {
      const manifest = JSON.parse(readZipFile(zip, 'manifest.json')) as {
        version: string;
        key?: string;
        permissions?: string[];
      };
      expect(manifest.version).toBe(pkg.version);
      expect(manifest.key).toBeUndefined();
      expect(manifest.permissions ?? []).not.toContain('tabs');
      expect(manifest.permissions ?? []).not.toContain('downloads');
      expect(manifest.permissions ?? []).toContain('activeTab');
    }

    // Verify Firefox manifest metadata
    const ffManifest = JSON.parse(readZipFile(firefoxZip, 'manifest.json')) as {
      version: string;
      browser_specific_settings?: {
        gecko?: {
          id?: string;
          data_collection_permissions?: { required?: string[] };
        };
      };
    };
    expect(ffManifest.version).toBe(pkg.version);
    expect(ffManifest.browser_specific_settings?.gecko?.id).toBe(
      'formundo@hashirsajid58200p.github.io'
    );
    expect(
      ffManifest.browser_specific_settings?.gecko?.data_collection_permissions?.required
    ).toEqual(['none']);

    // Verify no .env or secret files leaked into any archive
    for (const zip of [chromeZip, edgeZip, firefoxZip, firefoxSourceZip]) {
      const entries = readZipEntries(zip);
      const leaked = entries.filter((e) => /(^|\/)\.env(\.|$)|\.pem$|\.key$/i.test(e));
      expect(leaked).toEqual([]);
    }

    // Verify SHA256SUMS match every archive
    const sumsText = fs.readFileSync(sumsPath, 'utf-8').trim();
    const sumMap = new Map(
      sumsText.split('\n').map((line) => {
        const [hash, file] = line.trim().split(/\s+/);
        return [file!, hash!];
      })
    );
    for (const fp of [chromeZip, edgeZip, firefoxZip, firefoxSourceZip]) {
      const actual = crypto.createHash('sha256').update(fs.readFileSync(fp)).digest('hex');
      expect(sumMap.get(path.basename(fp))).toBe(actual);
    }
  });
});
