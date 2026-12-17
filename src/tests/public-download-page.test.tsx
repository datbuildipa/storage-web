import { describe, expect, it, vi, afterEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { PublicDownloadPage } from '@/pages/PublicDownloadPage';

describe('Standalone External Public Download Page (Section 21)', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('renders only shared file metadata and download button with zero admin sidebar or repo lists', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          id: 894215084,
          name: 'huong-dan-cong-khai.md',
          state: 'uploaded',
          content_type: 'text/markdown',
          size: 196,
          download_count: 42,
          updated_at: '2026-12-17T05:40:00Z',
          browser_download_url:
            'https://github.com/datbuildipa/storage-public/releases/download/storage-2026-12-001/huong-dan-cong-khai.md',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    );

    render(
      <MemoryRouter initialEntries={['/share?r=datbuildipa/storage-public&a=894215084']}>
        <Routes>
          <Route path="/share" element={<PublicDownloadPage />} />
        </Routes>
      </MemoryRouter>
    );

    expect(
      await screen.findByText('huong-dan-cong-khai.md')
    ).toBeInTheDocument();
    expect(screen.getByText('42')).toBeInTheDocument();
    expect(screen.getByText(/Tải xuống ngay/i)).toBeInTheDocument();

    // Ensure Admin Sidebar items are strictly absent
    expect(screen.queryByText('Kho lưu trữ (Repos)')).not.toBeInTheDocument();
    expect(screen.queryByText('Quản lý Releases')).not.toBeInTheDocument();
    expect(screen.queryByText('File Riêng tư')).not.toBeInTheDocument();
  });

  it('displays clean unavailable notice when file does not exist or was moved to Private (404)', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(JSON.stringify({ message: 'Not Found' }), { status: 404 })
    );

    render(
      <MemoryRouter initialEntries={['/share?r=datbuildipa/storage-private&a=99999']}>
        <Routes>
          <Route path="/share" element={<PublicDownloadPage />} />
        </Routes>
      </MemoryRouter>
    );

    expect(
      await screen.findByText(/Không tìm thấy file chia sẻ/i)
    ).toBeInTheDocument();
  });
});
