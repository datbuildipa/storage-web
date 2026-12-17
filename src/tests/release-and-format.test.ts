import { describe, expect, it } from 'vitest';
import {
  isManagedStorageRelease,
  releaseService,
} from '@/services/release.service';
import { MANAGED_RELEASE_MARKER } from '@/config/constants';
import {
  buildSafeAssetName,
  generateAutoRenamedFilename,
  getFileCategory,
  normalizeFolderPath,
} from '@/utils/format';
import { extractFilesFromFileList } from '@/utils/file';
import type { GitHubRelease } from '@/types/github';

function makeMockRelease(partial: Partial<GitHubRelease>): GitHubRelease {
  return {
    id: 1,
    url: 'https://api.github.com/repos/u/r/releases/1',
    upload_url: 'https://uploads.github.com/repos/u/r/releases/1/assets{?name,label}',
    html_url: 'https://github.com/u/r/releases/tag/v1.0.0',
    tag_name: 'v1.0.0',
    target_commitish: 'main',
    name: 'v1.0.0',
    body: '',
    draft: false,
    prerelease: false,
    created_at: '2026-12-01T00:00:00Z',
    published_at: '2026-12-01T00:00:00Z',
    assets: [],
    ...partial,
  };
}

describe('Release Tag Automation & Software Release Protection', () => {
  it('generates sequential monthly release tags accurately', () => {
    const tag1 = releaseService.computeNextReleaseTag(
      [],
      'storage',
      'monthly',
      '2026-12'
    );
    expect(tag1).toBe('storage-2026-12-001');

    const tag2 = releaseService.computeNextReleaseTag(
      ['storage-2026-12-001'],
      'storage',
      'monthly',
      '2026-12'
    );
    expect(tag2).toBe('storage-2026-12-002');

    const nextMonthTag = releaseService.computeNextReleaseTag(
      ['storage-2026-12-001', 'storage-2026-12-002'],
      'storage',
      'monthly',
      '2027-01'
    );
    expect(nextMonthTag).toBe('storage-2027-01-001');
  });

  it('never classifies software releases as managed storage releases', () => {
    const softwareRelease = makeMockRelease({
      tag_name: 'v2.4.0',
      name: 'Production Release v2.4.0',
      body: 'Changelog for software release',
    });
    expect(isManagedStorageRelease(softwareRelease, 'storage')).toBe(false);

    const managedByMarker = makeMockRelease({
      tag_name: 'storage-2026-12-001',
      name: '[Storage] storage-2026-12-001',
      body: `${MANAGED_RELEASE_MARKER}\nVolume 1`,
    });
    expect(isManagedStorageRelease(managedByMarker, 'storage')).toBe(true);
  });
});

describe('Virtual Folder Paths, Safe Asset Naming & File Categorization', () => {
  it('normalizes arbitrary virtual folder paths cleanly', () => {
    expect(normalizeFolderPath('')).toBe('/');
    expect(normalizeFolderPath('///Projects\\2026//Design/')).toBe(
      '/Projects/2026/Design'
    );
    expect(normalizeFolderPath('/../secret/./docs')).toBe('/secret/docs');
  });

  it('creates clean ASCII asset names from Vietnamese Unicode filenames and avoids collisions', () => {
    const existing = new Set<string>(['bao-cao-tai-chinh-2026.pdf']);
    const safe = buildSafeAssetName(
      'Báo cáo tài chính 2026.pdf',
      '12345678-aaaa-bbbb-cccc-000000000000',
      existing
    );
    expect(safe).toBe('Bao-cao-tai-chinh-2026-12345678.pdf');
  });

  it('auto-renames duplicate files with sequential counters', () => {
    const existing = new Set(['archive.zip', 'archive (1).zip']);
    expect(generateAutoRenamedFilename('archive.zip', existing)).toBe(
      'archive (2).zip'
    );
  });

  it('categorizes APK, EXE, JAR, RAR, PDF and video formats accurately', () => {
    expect(getFileCategory('app-release.apk', 'application/octet-stream')).toBe(
      'executable'
    );
    expect(getFileCategory('installer.exe', 'application/octet-stream')).toBe(
      'executable'
    );
    expect(getFileCategory('server.jar', 'application/java-archive')).toBe(
      'executable'
    );
    expect(getFileCategory('backup.rar', 'application/vnd.rar')).toBe('archive');
    expect(getFileCategory('demo.mp4', 'video/mp4')).toBe('video');
  });

  it('preserves nested virtual folder hierarchy from webkitdirectory uploads', () => {
    const f1 = new File(['hello'], 'ghi-chu.txt', { type: 'text/plain' });
    Object.defineProperty(f1, 'webkitRelativePath', {
      value: 'ThuMucUpload/TaiLieuCon/2026/ghi-chu.txt',
    });
    const extracted = extractFilesFromFileList([f1], '/Work');
    expect(extracted).toHaveLength(1);
    expect(extracted[0].relativeFolderPath).toBe(
      '/Work/ThuMucUpload/TaiLieuCon/2026'
    );
  });
});
