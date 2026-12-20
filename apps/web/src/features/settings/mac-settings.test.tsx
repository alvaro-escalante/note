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

// The sections as the dialog shows them: one shared copy of the preferences.
const load = async () => {
  const { MacSettingsSections } = await import('./mac-settings.js');
  const { MacUpdatesSection } = await import('./mac-updates.js');
  const { MacSettingsProvider } = await import('./mac-settings-context.js');
  const Mac = () => (
    <MacSettingsProvider>
      <MacUpdatesSection />
      <MacSettingsSections />
    </MacSettingsProvider>
  );
  return { Mac };
};

describe('Settings > Downloads and Mac app', () => {
  it('is hidden in the browser and on Android', async () => {
    const { Mac } = await load();
    const { container } = render(<Mac />);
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
    const { Mac } = await load();
    render(<Mac />);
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
    // Mac app switches keep the download choice made above.
    await act(async () => {
      fireEvent.click(
        screen.getByRole('switch', { name: 'Keep running in the menu bar' }),
      );
    });
    expect(saveSettings).toHaveBeenLastCalledWith(
      expect.objectContaining({
        downloadFolder: '/Users/me/Desktop',
        askWhereToSave: true,
        runInMenuBar: true,
      }),
    );
    const shortcut = screen.getByRole('textbox', {
      name: 'Quick note shortcut',
    });
    await act(async () => {
      fireEvent.change(shortcut, { target: { value: ' Command+Option+N ' } });
      fireEvent.blur(shortcut);
    });
    expect(saveSettings).toHaveBeenLastCalledWith(
      expect.objectContaining({ shortcut: 'Command+Option+N' }),
    );
    // Updates: Ask me first by default, automatic when chosen.
    expect(
      (screen.getByRole('radio', { name: 'Ask me first' }) as HTMLInputElement)
        .checked,
    ).toBe(true);
    await act(async () => {
      fireEvent.click(
        screen.getByRole('radio', { name: 'Install updates automatically' }),
      );
    });
    expect(saveSettings).toHaveBeenLastCalledWith(
      expect.objectContaining({ autoUpdate: true, runInMenuBar: true }),
    );
  });
});
