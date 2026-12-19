import fs from 'node:fs/promises';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { _electron as electron, expect, test } from '@playwright/test';

const require = createRequire(import.meta.url);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '../../..');
const mainEntry = path.resolve(repoRoot, 'dist/cncjs/main.js');
const screenshotDir = path.resolve(repoRoot, 'output/e2e/plotter');

const dragOnRect = async (page, rectBox, fromFrac, toFrac) => {
  const x1 = rectBox.x + rectBox.width * fromFrac.x;
  const y1 = rectBox.y + rectBox.height * fromFrac.y;
  const x2 = rectBox.x + rectBox.width * toFrac.x;
  const y2 = rectBox.y + rectBox.height * toFrac.y;
  await page.mouse.move(x1, y1);
  await page.mouse.down();
  await page.mouse.move(x2, y2, { steps: 6 });
  await page.mouse.up();
};

const clickOnRect = async (page, rectBox, frac, options = {}) => {
  const x = rectBox.x + rectBox.width * frac.x;
  const y = rectBox.y + rectBox.height * frac.y;
  const modifiers = options.modifiers || [];
  for (const mod of modifiers) {
    await page.keyboard.down(mod);
  }
  try {
    await page.mouse.click(x, y);
  } finally {
    for (const mod of [...modifiers].reverse()) {
      await page.keyboard.up(mod);
    }
  }
};

test.describe('GRBL Pen Plotter Electron E2E (30-Step Simulation)', () => {
  let tmpRoot;
  let electronApp;

  test.beforeAll(async () => {
    await fs.mkdir(screenshotDir, { recursive: true });
    tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'grbl-plotter-e2e-'));
  });

  test.afterAll(async () => {
    if (electronApp) {
      try {
        await electronApp.close();
      } catch (_err) {
        // Ignore if already closed
      }
      electronApp = null;
    }
    if (tmpRoot) {
      await fs.rm(tmpRoot, { recursive: true, force: true });
    }
  });

  test('executes full 30-step desktop workflow against simulated GRBL controller', async () => {
    const homeDir = path.join(tmpRoot, 'home');
    const userDataDir = path.join(tmpRoot, 'userdata');
    const xdgConfigHome = path.join(tmpRoot, 'xdg-config');
    await Promise.all([
      fs.mkdir(homeDir, { recursive: true }),
      fs.mkdir(userDataDir, { recursive: true }),
      fs.mkdir(xdgConfigHome, { recursive: true }),
    ]);

    const svgFixturePath = path.join(tmpRoot, 'arc-test.svg');
    await fs.writeFile(
      svgFixturePath,
      '<svg xmlns="http://www.w3.org/2000/svg" width="40mm" height="40mm" viewBox="0 0 40 40"><path d="M 5 20 L 15 10 A 10 10 0 0 1 35 20 Z" fill="none" stroke="#000"/></svg>',
      'utf8'
    );

    const launchEnv = { ...process.env };
    delete launchEnv.ELECTRON_RUN_AS_NODE;
    launchEnv.HOME = homeDir;
    launchEnv.USERPROFILE = homeDir;
    launchEnv.XDG_CONFIG_HOME = xdgConfigHome;
    launchEnv.TMPDIR = tmpRoot;
    launchEnv.TMP = tmpRoot;
    launchEnv.TEMP = tmpRoot;
    launchEnv.NODE_ENV = 'production';

    const electronExecutable = require('electron');

    // Step 1: Launch real packaged Electron application
    electronApp = await electron.launch({
      executablePath: electronExecutable,
      args: [mainEntry, `--user-data-dir=${userDataDir}`],
      env: launchEnv,
    });

    const childProc = electronApp.process();
    const consoleErrors = [];
    const pageErrors = [];

    const page = await electronApp.firstWindow();
    page.on('console', (msg) => {
      if (msg.type() === 'error') {
        consoleErrors.push(msg.text());
      }
    });
    page.on('pageerror', (err) => {
      pageErrors.push(err);
    });

    // Verify Plotter Studio layout renders cleanly
    await page.locator('.gpp-studio').waitFor({ state: 'visible', timeout: 30000 });
    await expect(page.locator('.gpp-brand')).toContainText('GRBL Pen Plotter');
    await expect(page.locator('.gpp-toolrail')).toBeVisible();
    await expect(page.locator('.gpp-canvas-svg')).toBeVisible();
    await expect(page.locator('.gpp-inspector')).toBeVisible();
    await expect(page.locator('.gpp-statusbar')).toBeVisible();

    // Steps 2–4: Initialize simulator, connect to simulated GRBL, confirm identity & status
    await page.getByRole('button', { name: 'Device', exact: true }).click();
    const portSelect = page.locator('.gpp-inspector select').first();
    await expect(portSelect).toBeVisible();
    await expect(portSelect.locator('option[value="sim://grbl-pen-plotter"]')).toBeAttached({ timeout: 15000 });
    await portSelect.selectOption('sim://grbl-pen-plotter');
    await page.getByRole('button', { name: 'Connect', exact: true }).click();

    await expect(page.locator('.gpp-conn-pill')).toContainText('SIM · Idle', { timeout: 15000 });
    const serialLogBox = page.locator('.gpp-inspector .gpp-mono-box');
    await expect(serialLogBox).toContainText('Grbl 1.1', { timeout: 10000 });
    await page.screenshot({ path: path.join(screenshotDir, '01-connected-sim.png') });

    // Step 5: Create drawing containing rectangle, circle, line, and vector text
    const workAreaRect = page.locator('.gpp-canvas-svg > g > rect').first();
    const rectBox = await workAreaRect.boundingBox();
    expect(rectBox).toBeTruthy();

    // Rectangle (top-left quadrant, clear of .gpp-empty-state overlay; top edge at y=0.10, x=0.08..0.22)
    await page.locator('.gpp-tool-btn[title="Rectangle (R)"]').click();
    await dragOnRect(page, rectBox, { x: 0.08, y: 0.1 }, { x: 0.22, y: 0.28 });
    await expect(page.locator('.gpp-statusbar')).toContainText('Objects: 1');

    // Circle
    await page.locator('.gpp-tool-btn[title="Circle (C)"]').click();
    await dragOnRect(page, rectBox, { x: 0.55, y: 0.25 }, { x: 0.65, y: 0.25 });
    await expect(page.locator('.gpp-statusbar')).toContainText('Objects: 2');

    // Line (at y=0.6, x=0.15..0.45)
    await page.locator('.gpp-tool-btn[title="Line (L)"]').click();
    await dragOnRect(page, rectBox, { x: 0.15, y: 0.6 }, { x: 0.45, y: 0.6 });
    await expect(page.locator('.gpp-statusbar')).toContainText('Objects: 3');

    // Text
    await page.locator('.gpp-tool-btn[title="Text to Path (T)"]').click();
    await clickOnRect(page, rectBox, { x: 0.55, y: 0.7 });
    await expect(page.locator('.gpp-statusbar')).toContainText('Objects: 4');

    // Steps 6–7: Import SVG containing <path> and elliptical arc (A), verify geometry
    const [svgChooser] = await Promise.all([
      page.waitForEvent('filechooser'),
      page.locator('.gpp-tool-btn[title="Import SVG"]').click(),
    ]);
    await svgChooser.setFiles(svgFixturePath);
    await expect(page.locator('.gpp-statusbar')).toContainText('Objects: 5');

    // Selected imported SVG renders blue selection path (#38bdf8) with arc-tessellated segments
    const selectedSvgPath = page.locator('.gpp-canvas-svg path[stroke="#38bdf8"]').first();
    await expect(selectedSvgPath).toBeVisible();
    const importedPathD = await selectedSvgPath.getAttribute('d');
    expect((importedPathD || '').split('L ').length).toBeGreaterThan(4);
    await page.screenshot({ path: path.join(screenshotDir, '02-drawing-and-svg.png') });

    // Step 8: Exercise selection and multi-selection
    await page.locator('.gpp-tool-btn[title="Select / Move (V)"]').click();
    await page.getByRole('button', { name: 'Properties', exact: true }).click();

    // Click top edge of Rectangle -> single selection shows Object: Rectangle and Bounds row
    await clickOnRect(page, rectBox, { x: 0.15, y: 0.1 });
    await expect(page.locator('.gpp-inspector')).toContainText('Object: Rectangle');
    await expect(page.locator('.gpp-inspector')).toContainText('Bounds');

    // Shift+click Line -> multi-selection hides single-object Bounds while keeping Alignment & Actions
    await clickOnRect(page, rectBox, { x: 0.3, y: 0.6 }, { modifiers: ['Shift'] });
    await expect(page.locator('.gpp-inspector')).toContainText('Alignment & Actions');
    await expect(page.locator('.gpp-inspector')).not.toContainText('Bounds');

    // Step 9: Exercise movement and deletion (click empty space first to clear multi-selection)
    await clickOnRect(page, rectBox, { x: 0.02, y: 0.02 });
    await clickOnRect(page, rectBox, { x: 0.15, y: 0.1 });
    await expect(page.locator('.gpp-inspector')).toContainText('Object: Rectangle');
    const rectPathBeforeMove = await page.locator('.gpp-canvas-svg path[stroke="#38bdf8"]').first().getAttribute('d');
    await dragOnRect(page, rectBox, { x: 0.15, y: 0.1 }, { x: 0.2, y: 0.15 });
    const rectPathAfterMove = await page.locator('.gpp-canvas-svg path[stroke="#38bdf8"]').first().getAttribute('d');
    expect(rectPathAfterMove).not.toBe(rectPathBeforeMove);

    await page.getByRole('button', { name: 'Delete', exact: true }).click();
    await expect(page.locator('.gpp-statusbar')).toContainText('Objects: 4');

    // Step 10: Exercise undo and redo (plus grid/snap/zoom)
    await page.locator('.gpp-tool-btn[title="Undo (Cmd/Ctrl+Z)"]').click();
    await expect(page.locator('.gpp-statusbar')).toContainText('Objects: 5');
    await page.locator('.gpp-tool-btn[title="Redo (Cmd/Ctrl+Shift+Z)"]').click();
    await expect(page.locator('.gpp-statusbar')).toContainText('Objects: 4');
    await page.locator('.gpp-tool-btn[title="Undo (Cmd/Ctrl+Z)"]').click();
    await expect(page.locator('.gpp-statusbar')).toContainText('Objects: 5');

    await page.getByRole('button', { name: 'Grid: On', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Grid: Off', exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Grid: Off', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Grid: On', exact: true })).toBeVisible();

    await page.getByRole('button', { name: 'Snap: Off', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Snap: 5mm', exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Snap: 5mm', exact: true }).click();

    await page.locator('.gpp-canvas-overlay-controls button', { hasText: '+' }).click();
    await page.locator('.gpp-canvas-overlay-controls button', { hasText: '−' }).click();
    await page.locator('.gpp-canvas-overlay-controls button', { hasText: 'Fit' }).click();

    // Steps 11–14: Generate G-code, validate syntax/bounds/units/feed/pen-control, open plot preview
    await page.getByRole('button', { name: 'Plot & G-code', exact: true }).click();
    const drawFeedInput = page.locator('.gpp-inspector .gpp-field', { hasText: 'Draw Feed (mm/min)' }).locator('input');
    await drawFeedInput.fill('4000');

    await page.locator('.gpp-topbar').getByRole('button', { name: 'Generate G-Code', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Plot Preview', exact: true })).toHaveClass(/active/);
    await expect(page.locator('.gpp-inspector')).toContainText('Within Bounds');
    await expect(page.locator('.gpp-inspector')).toContainText('Valid GRBL 1.1');

    const gcodeBoxText = await page.locator('.gpp-inspector .gpp-mono-box').textContent();
    expect(gcodeBoxText).toContain('G21');
    expect(gcodeBoxText).toContain('G90');
    expect(gcodeBoxText).toContain('G0 Z5');
    expect(gcodeBoxText).toContain('G1 Z0');
    expect(gcodeBoxText).toMatch(/F\d+/);

    // PlotPreviewCanvas renders draw/rapid <line> segments
    const previewLineCount = await page.locator('.gpp-canvas-svg line').count();
    expect(previewLineCount).toBeGreaterThan(10);
    await page.screenshot({ path: path.join(screenshotDir, '03-gcode-and-preview.png') });

    // Steps 15–19: Execute generated G-code, verify acks/progress, pause, resume, stop
    const plotBtn = page.getByRole('button', { name: 'Plot', exact: true });
    const pauseBtn = page.getByRole('button', { name: 'Pause', exact: true });
    const resumeBtn = page.getByRole('button', { name: 'Resume', exact: true });
    const stopBtn = page.getByRole('button', { name: 'Stop', exact: true });

    await plotBtn.click();
    await expect(pauseBtn).toBeEnabled({ timeout: 10000 });
    await expect(page.locator('.gpp-statusbar')).toContainText('Stream:', { timeout: 10000 });
    await expect(page.locator('.gpp-statusbar')).not.toContainText('Stream: 0/', { timeout: 10000 });
    await page.screenshot({ path: path.join(screenshotDir, '04-streaming-active.png') });

    await pauseBtn.click();
    await expect(resumeBtn).toBeEnabled({ timeout: 10000 });
    await expect(pauseBtn).toBeDisabled();

    await resumeBtn.click();
    await expect(pauseBtn).toBeEnabled({ timeout: 10000 });
    await expect(page.locator('.gpp-conn-pill')).toContainText('SIM · Run', { timeout: 5000 });

    await stopBtn.click();
    await expect(stopBtn).toBeDisabled({ timeout: 10000 });

    // Wait deterministically for force-stop reset to settle into Alarm (ALARM:3) or Idle
    const connPill = page.locator('.gpp-conn-pill');
    const errorBanner = page.locator('[data-testid="plotter-error-banner"][role="alert"]');
    await expect(connPill).toContainText(/SIM · (Alarm|Idle)/, { timeout: 15000 });
    await page.getByRole('button', { name: 'Control', exact: true }).click();
    if ((await connPill.textContent() || '').includes('Alarm')) {
      await expect(plotBtn).toBeDisabled();
      await expect(errorBanner).toContainText('ALARM:3', { timeout: 5000 });
      await page.getByRole('button', { name: 'Unlock ($X)', exact: true }).click();
      await expect(connPill).toContainText('SIM · Idle', { timeout: 10000 });
      await expect(errorBanner).toBeHidden();
    }
    await expect(plotBtn).toBeEnabled({ timeout: 10000 });

    // Steps 20–21: Inject error:20, verify error banner & serial log reporting and recovery
    await page.getByRole('button', { name: 'Device', exact: true }).click();
    await page.getByRole('button', { name: 'Sim error:20', exact: true }).click();

    await page.getByRole('button', { name: 'Control', exact: true }).click();
    const mdiInput = page.locator('input[placeholder="e.g. G0 X10 Y10 or $$"]');
    await mdiInput.fill('G0 X5 Y5');
    await page.getByRole('button', { name: 'Send', exact: true }).click();

    await expect(errorBanner).toBeVisible({ timeout: 10000 });
    await expect(errorBanner).toContainText('error:20');

    await page.getByRole('button', { name: 'Device', exact: true }).click();
    await expect(serialLogBox).toContainText('error:20', { timeout: 10000 });

    await page.locator('[data-testid="plotter-error-dismiss"]').click();
    await expect(errorBanner).toBeHidden();

    // Verify controller stays responsive after error:20
    await page.getByRole('button', { name: '$G Parser', exact: true }).click();
    await expect(serialLogBox).toContainText('[GC:', { timeout: 10000 });

    // Steps 22–23: Simulate controller disconnection, verify handling & reconnection
    await page.getByRole('button', { name: 'Sim Disconnect', exact: true }).click();
    await expect(page.locator('.gpp-conn-pill')).toContainText('OFF · Disconnected', { timeout: 10000 });
    await expect(page.getByRole('button', { name: 'Connect', exact: true })).toBeVisible();
    await page.screenshot({ path: path.join(screenshotDir, '05-after-disconnect.png') });

    await page.getByRole('button', { name: 'Connect', exact: true }).click();
    await expect(page.locator('.gpp-conn-pill')).toContainText('SIM · Idle', { timeout: 15000 });

    // Step 24: Reset simulated controller
    await page.getByRole('button', { name: 'Control', exact: true }).click();
    await page.getByRole('button', { name: 'Soft Reset (Ctrl-X)', exact: true }).click();
    await expect(page.locator('.gpp-conn-pill')).toContainText('SIM · Idle', { timeout: 10000 });

    // Steps 25–27: Save project, clear to New, reopen project, verify drawing & settings persist
    await expect(page.locator('.gpp-statusbar')).toContainText('Objects: 5');
    await page.locator('.gpp-doc-name').fill('E2E Sprint Test');
    const savedProjectPath = path.join(tmpRoot, 'saved-project.gpp.json');
    const downloadDonePromise = electronApp.evaluate(({ session }, destPath) => new Promise((resolve) => {
      session.defaultSession.once('will-download', (_event, item) => {
        item.setSavePath(destPath);
        item.once('done', (_e, state) => resolve(state));
      });
    }), savedProjectPath);
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    const downloadState = await downloadDonePromise;
    expect(downloadState).toBe('completed');
    await expect(page.locator('.gpp-statusbar')).toContainText('Objects: 5');

    await page.getByRole('button', { name: 'New', exact: true }).click();
    await expect(page.locator('.gpp-statusbar')).toContainText('Objects: 0');

    const [projectChooser] = await Promise.all([
      page.waitForEvent('filechooser'),
      page.getByRole('button', { name: 'Open', exact: true }).click(),
    ]);
    await projectChooser.setFiles(savedProjectPath);

    await expect(page.locator('.gpp-doc-name')).toHaveValue('E2E Sprint Test');
    await expect(page.locator('.gpp-statusbar')).toContainText('Objects: 5');
    await page.getByRole('button', { name: 'Plot & G-code', exact: true }).click();
    await expect(page.locator('.gpp-inspector .gpp-field', { hasText: 'Draw Feed (mm/min)' }).locator('input')).toHaveValue('4000');
    await page.screenshot({ path: path.join(screenshotDir, '06-project-reopened.png') });

    // Step 28: Disconnect cleanly
    await page.getByRole('button', { name: 'Device', exact: true }).click();
    await page.getByRole('button', { name: 'Disconnect', exact: true }).click();
    await expect(page.locator('.gpp-conn-pill')).toContainText('OFF · Disconnected', { timeout: 10000 });

    // Verify zero console/page errors throughout entire E2E workflow
    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);

    // Steps 29–30: Close application cleanly and verify no lingering process remains
    const exitPromise = new Promise((resolve) => {
      if (!childProc || childProc.exitCode !== null) {
        resolve(childProc ? childProc.exitCode : 0);
        return;
      }
      childProc.once('exit', (code) => resolve(code));
    });
    await electronApp.close();
    electronApp = null;
    await exitPromise;
    expect(childProc.exitCode !== null || childProc.killed).toBe(true);
  });
});
