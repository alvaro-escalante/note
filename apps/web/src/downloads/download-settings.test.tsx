import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

afterEach(() => {
  delete window.notexDesktop;
  vi.resetModules();
});

const settings = {
  apiOrigin: 'https://notes.example',
  shortcut: '',
  launchAtLogin: false,
  runInMenuBar: false,
  downloadFolder: '',
  askWhereToSave: false,
  signedIn: true,
  shortcutWarning: '',
  downloadPath: '/Users/me/Downloads',
};

describe('Settings > Downloads', () => {
  it('is hidden in the browser and on Android', async () => {
    const { DownloadSettingsSection } = await import('./download-settings.js');
    const { container } = render(<DownloadSettingsSection />);
    expect(container.textContent).toBe('');
  });

  it('on the Mac picks a folder and switches to asking each time', async () => {
    const saveSettings = vi.fn(async (next: object) => ({
      ...settings,
      ...next,
      downloadPath:
        (next as { downloadFolder?: string }).downloadFolder ||
        settings.downloadPath,
    }));
    window.notexDesktop = {
      settings: vi.fn(async () => settings),
      saveSettings,
      chooseDownloadFolder: vi.fn(async () => '/Users/me/Desktop'),
    } as unknown as NonNullable<typeof window.notexDesktop>;
    const { DownloadSettingsSection } = await import('./download-settings.js');
    render(<DownloadSettingsSection />);
    expect(
      await screen.findByText('Downloads', { selector: 'b' }),
    ).toBeTruthy();
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Change…' }));
    });
    expect(saveSettings).toHaveBeenLastCalledWith(
      expect.objectContaining({
        downloadFolder: '/Users/me/Desktop',
        askWhereToSave: false,
      }),
    );
    expect(screen.getByText('Desktop', { selector: 'b' })).toBeTruthy();
    await act(async () => {
      fireEvent.click(
        screen.getByRole('radio', { name: 'Ask where to save each time' }),
      );
    });
    expect(saveSettings).toHaveBeenLastCalledWith(
      expect.objectContaining({
        downloadFolder: '/Users/me/Desktop',
        askWhereToSave: true,
      }),
    );
    expect(saveSettings.mock.calls[0]![0]).not.toHaveProperty('signedIn');
  });
});
