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
  fitToScreen: true,
  smallestZoom: 0.85,
  signedIn: true,
  shortcutWarning: '',
  downloadPath: '/Users/me/Downloads',
};

describe('Settings > Downloads and Mac app', () => {
  it('turns off fitting to the screen and picks a smallest size', async () => {
    const saveSettings = vi.fn(async (next: object) => ({
      ...settings,
      ...next,
    }));
    window.notexDesktop = {
      settings: vi.fn(async () => settings),
      saveSettings,
      chooseDownloadFolder: vi.fn(async () => ''),
    } as unknown as NonNullable<typeof window.notexDesktop>;
    const { MacSettingsSections } = await import('./mac-settings.js');
    render(<MacSettingsSections />);
    const size = await screen.findByRole('combobox', { name: 'Smallest size' });
    await vi.waitFor(() =>
      expect((size as HTMLSelectElement).value).toBe('0.85'),
    );
    await act(async () => {
      fireEvent.change(size, { target: { value: '0.75' } });
    });
    expect(saveSettings).toHaveBeenLastCalledWith(
      expect.objectContaining({ fitToScreen: true, smallestZoom: 0.75 }),
    );
    await act(async () => {
      fireEvent.click(
        screen.getByRole('switch', { name: 'Fit to screen size' }),
      );
    });
    expect(saveSettings).toHaveBeenLastCalledWith(
      expect.objectContaining({ fitToScreen: false }),
    );
    expect(
      (
        screen.getByRole('combobox', {
          name: 'Smallest size',
        }) as HTMLSelectElement
      ).disabled,
    ).toBe(true);
  });

  it('is hidden in the browser and on Android', async () => {
    const { MacSettingsSections } = await import('./mac-settings.js');
    const { container } = render(<MacSettingsSections />);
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
    const { MacSettingsSections } = await import('./mac-settings.js');
    render(<MacSettingsSections />);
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
  });
});
