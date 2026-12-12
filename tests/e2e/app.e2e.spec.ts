import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { _electron as electron, expect, test } from '@playwright/test';
import sharp from 'sharp';

test.describe('Morphe Electron Desktop E2E', () => {
  test('launches desktop app, imports real image, previews, exports via job queue, and verifies output on disk', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'morphe-e2e-'));
    const inputPng = path.join(tmpDir, 'e2e_sample.png');
    const outDir = path.join(tmpDir, 'output');
    fs.mkdirSync(outDir, { recursive: true });

    await sharp({
      create: { width: 160, height: 120, channels: 4, background: { r: 37, g: 99, b: 235, alpha: 1 } },
    })
      .png()
      .toFile(inputPng);

    const appPath = path.resolve(process.cwd(), 'dist-main', 'main', 'index.js');
    const userDataDir = path.join(tmpDir, 'user-data');
    const electronApp = await electron.launch({
      args: [appPath, `--user-data-dir=${userDataDir}`],
      env: {
        ...process.env,
        NODE_ENV: 'production',
        APPDATA: path.join(tmpDir, 'appdata'),
        LOCALAPPDATA: path.join(tmpDir, 'localappdata'),
      },
    });

    const pageErrors: string[] = [];
    const consoleErrors: string[] = [];

    try {
      const window = await electronApp.firstWindow();
      window.on('pageerror', (err) => pageErrors.push(err.message));
      window.on('console', (msg) => {
        if (msg.type() === 'error') consoleErrors.push(msg.text());
      });
      await window.waitForLoadState('domcontentloaded');
      await expect(window).toHaveTitle(/Morphe/);

      // Home workspace renders dropzone and capabilities
      await expect(window.getByText('Drop images, videos, GIFs, or folders here')).toBeVisible();
      await expect(window.getByText('Detected System Capabilities')).toBeVisible();

      const gotIt = window.getByRole('button', { name: 'Got it' });
      if (await gotIt.isVisible()) {
        await gotIt.click();
      }

      // Stub native open dialog in Electron main to return our generated fixture cleanly
      await electronApp.evaluate(({ dialog }, filePath) => {
        dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [filePath] });
      }, inputPng);

      // Click Import Files in TopBar
      await window.getByRole('button', { name: 'Import Files' }).click();
      await expect(window.getByText('Workspace Queue (1)')).toBeVisible();
      await expect(window.getByText('e2e_sample.png')).toBeVisible();

      // Navigate to Image Tools and verify live preview & export flow
      await window.getByTestId('nav-image').click();
      await expect(window.getByRole('heading', { name: 'Image Tools' })).toBeVisible();
      await expect(window.getByText('160 × 120 px')).toBeVisible();

      // Point output folder to tmpDir/output
      const outInput = window.getByLabel('Output folder');
      await outInput.fill(outDir);

      // Trigger Export Image
      await window.getByRole('button', { name: 'Export Image' }).click();
      await expect(window.getByRole('heading', { name: 'Job Queue & History' })).toBeVisible();

      // Wait for job completion
      await expect(window.getByText('completed', { exact: true }).first()).toBeVisible({ timeout: 20000 });

      const exportedFiles = fs.readdirSync(outDir);
      expect(exportedFiles.some((f) => f.endsWith('.webp'))).toBe(true);

      // Check remaining routes + Ctrl+K launcher + Settings
      await window.getByTestId('nav-video').click();
      await expect(window.getByRole('heading', { name: 'Video Tools' })).toBeVisible();

      await window.getByTestId('nav-gif').click();
      await expect(window.getByRole('heading', { name: 'GIF & Frame Studio' })).toBeVisible();

      await window.getByTestId('nav-batch').click();
      await expect(window.getByRole('heading', { name: 'Batch Studio & Workflow Builder' })).toBeVisible();

      await window.getByTestId('nav-inspector').click();
      await expect(window.getByRole('heading', { name: 'Media Inspector' })).toBeVisible();

      await window.getByTestId('nav-presets').click();
      await expect(window.getByRole('heading', { name: 'Presets & Saved Workflows' })).toBeVisible();

      await window.getByTestId('nav-settings').click();
      await expect(window.getByRole('heading', { name: 'Settings, Models & Notices' })).toBeVisible();
      await window.getByRole('tab', { name: 'AI Models & Engines' }).click();
      await expect(window.getByText('ONNX ESPCN Super-Resolution (3x Fast)')).toBeVisible();
      await window.getByRole('tab', { name: 'Licenses & Feature Matrix' }).click();
      await expect(window.getByText('Runtime Feature Status Matrix')).toBeVisible();

      await window.keyboard.press('Control+k');
      await expect(window.getByRole('dialog', { name: 'Command Launcher' })).toBeVisible();
      await window.getByPlaceholder('Search tools, formats, workflows, or settings...').fill('Home');
      await window.getByRole('button', { name: /Home Workspace/i }).click();
      await expect(window.getByRole('heading', { name: 'Home Workspace' })).toBeVisible();

      expect(pageErrors).toEqual([]);
      expect(consoleErrors).toEqual([]);
    } finally {
      await electronApp.close();
      fs.rmSync(tmpDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
    }
  });
});
