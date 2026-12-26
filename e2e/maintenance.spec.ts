import { test, expect, Page } from '@playwright/test';
import { visibleText } from './helpers';

// First bundle compile can be slow; give the initial hydration extra room.
const HYDRATE_TIMEOUT = 90_000;

const waitForApp = async (page: Page) => {
  await page.getByText('No generators yet').waitFor({ timeout: HYDRATE_TIMEOUT });
};

const openMaintenanceTab = (page: Page) => page.getByTestId('detail-tab-maintenance').first().click();

test.describe('Maintenance feature (web e2e)', () => {
  test('create a generator and a maintenance task via the UI', async ({ page }) => {
    await page.goto('/');
    await waitForApp(page);

    // Create a generator
    await page.locator('[data-testid="fab-add-generator"]').click();
    await page.locator('[data-testid="input-generator-name"]').fill('E2E Generator');
    await page.locator('[data-testid="save-generator"]').click();

    // Open it
    await page.getByText('E2E Generator').first().click();

    // Go to the Maintenance tab (label like "Maintenance (0)")
    await openMaintenanceTab(page);

    // Add a maintenance task
    await page.getByText('Add Maintenance Task').click();
    await page.locator('[data-testid="input-maintenance-title"]').fill('Oil change');
    await page.locator('[data-testid="input-maintenance-hours"]').fill('250');
    await page.locator('[data-testid="save-maintenance"]').click();

    // Back on the detail screen — ensure the Maintenance tab content is visible
    await openMaintenanceTab(page);
    await expect(page.getByText('Oil change').first()).toBeVisible();
    // A fresh generator (0 engine hours) is well within the interval: the full interval is left
    await expect(page.getByText('250 h left').first()).toBeVisible();
  });

  test('an overdue task reads "Due now" and resets to "OK" after servicing', async ({ page }) => {
    // Seed an overdue (date-based) maintenance task directly into web storage.
    await page.addInitScript(() => {
      const now = new Date().toISOString();
      localStorage.setItem(
        '@generators',
        JSON.stringify([
          {
            id: 'g-seed',
            name: 'Seeded Gen',
            purchaseDate: '2025-01-01',
            createdAt: now,
            lastModified: now,
            syncStatus: 'synced',
          },
        ])
      );
      localStorage.setItem(
        '@maintenance_tasks',
        JSON.stringify([
          {
            id: 'm-seed',
            generatorId: 'g-seed',
            title: 'Seeded Service',
            intervalDays: 30,
            lastServiceHours: 0,
            lastServiceDate: '2025-01-01', // long overdue
            createdAt: now,
            lastModified: now,
            syncStatus: 'synced',
          },
        ])
      );
    });

    await page.goto('/');
    await page.getByText('Seeded Gen').waitFor({ timeout: HYDRATE_TIMEOUT });

    // Home row surfaces the overdue task with the ▲ cue
    await expect(page.getByTestId('home-maintenance-g-seed')).toContainText('▲ Seeded Service · ');
    await expect(page.getByTestId('home-maintenance-g-seed')).toContainText('days overdue');

    // Open the generator and go to Maintenance
    await page.getByText('Seeded Gen').first().click();
    await openMaintenanceTab(page);

    await expect(visibleText(page, 'Seeded Service', true).first()).toBeVisible();
    await expect(visibleText(page, /^▲ \d+ days overdue$/).first()).toBeVisible();

    // Mark it serviced -> resets to today -> the whole interval is left
    await page.getByTestId('mark-serviced-m-seed').click();
    await expect(visibleText(page, '30 days left').first()).toBeVisible();
    await expect(visibleText(page, /days overdue/)).toHaveCount(0);
  });
  test('3.4: marking a task serviced keeps a history; a record can get a cost and be deleted', async ({ page }) => {
    await page.addInitScript(() => {
      if (localStorage.getItem('@generators')) return; // seed once: the test reloads nothing, but be safe
      const now = new Date().toISOString();
      const meta = { createdAt: now, lastModified: now, syncStatus: 'synced' };
      localStorage.setItem('@generators', JSON.stringify([{ id: 'g-h', name: 'History Gen', purchaseDate: '2025-01-01', ...meta }]));
      localStorage.setItem(
        '@work_sessions',
        JSON.stringify([{ id: 's-h', generatorId: 'g-h', date: '2025-02-01', startTime: '09:00', endTime: '12:00', hours: 52.5, isActive: false, ...meta }])
      );
      localStorage.setItem(
        '@maintenance_tasks',
        JSON.stringify([{ id: 'm-h', generatorId: 'g-h', title: 'Oil change', intervalHours: 50, lastServiceHours: 0, lastServiceDate: '2025-01-01', ...meta }])
      );
    });
    await page.goto('/');
    await page.getByText('History Gen').waitFor({ timeout: HYDRATE_TIMEOUT });
    await page.getByText('History Gen').first().click();
    await openMaintenanceTab(page);

    // 52.5 h on a 50 h interval: overdue; the history is still empty
    await expect(visibleText(page, /^▲ 2[.,]5 h overdue$/).first()).toBeVisible();
    await expect(page.getByTestId('service-history-title')).toBeVisible();
    await expect(visibleText(page, /Completed services appear here/).first()).toBeVisible();

    // Done -> interval restarts, the service is in the history, the snackbar opens its details
    await page.getByTestId('mark-serviced-m-h').click();
    await expect(visibleText(page, '50 h left').first()).toBeVisible();
    await expect(page.locator('[data-testid^="service-record-"]')).toHaveCount(1);
    await expect(page.locator('[data-testid^="service-record-"]').first()).toContainText('at 52.5 h');
    await page.getByTestId('snackbar-action').click();
    await page.getByTestId('input-service-cost').fill('320');
    await page.getByTestId('input-service-hours').fill('50');
    await page.getByTestId('save-service-record').click();

    // The edited (latest) record moved the task with it: 50 h + 50 h interval, 52.5 h on the clock
    await expect(page.locator('[data-testid^="service-record-"]').first()).toContainText('320');
    await expect(page.locator('[data-testid^="service-record-"]').first()).toContainText('at 50.0 h');
    await expect(visibleText(page, '47.5 h left').first()).toBeVisible();

    // An earlier oil change added by hand is kept in the history and does not move the task
    await page.getByTestId('detail-add-service-record').click();
    await page.getByTestId('filter-m-h').click();
    await expect(page.getByTestId('input-service-title')).toHaveValue('Oil change');
    await page.getByTestId('input-service-hours').fill('10');
    await page.getByTestId('save-service-record').click();
    await expect(page.locator('[data-testid^="service-record-"]')).toHaveCount(2);
    await expect(visibleText(page, '47.5 h left').first()).toBeVisible();

    // Deleting the latest record takes the task back to the earlier service (10 h + 50 = due at 60 h)
    await page.locator('[data-testid^="service-record-"]').first().click();
    await page.getByTestId('delete-service-record').click();
    await page.getByTestId('confirm-delete').click();
    await expect(page.locator('[data-testid^="service-record-"]')).toHaveCount(1);
    await expect(visibleText(page, '7.5 h left').first()).toBeVisible();

    const stored = await page.evaluate(() => JSON.parse(localStorage.getItem('@service_records') || '[]'));
    expect(stored).toMatchObject([{ generatorId: 'g-h', taskId: 'm-h', title: 'Oil change', engineHours: 10, syncStatus: 'pending' }]);
  });

  test('3.4: the hour meter reading sets the engine hours without touching sessions', async ({ page }) => {
    await page.addInitScript(() => {
      const now = new Date().toISOString();
      const meta = { createdAt: now, lastModified: now, syncStatus: 'synced' };
      localStorage.setItem('@generators', JSON.stringify([{ id: 'g-m', name: 'Meter Gen', purchaseDate: '2025-01-01', ...meta }]));
      localStorage.setItem(
        '@work_sessions',
        JSON.stringify([{ id: 's-m', generatorId: 'g-m', date: '2025-02-01', startTime: '09:00', endTime: '12:00', hours: 3, isActive: false, ...meta }])
      );
    });
    await page.goto('/');
    await page.getByText('Meter Gen').waitFor({ timeout: HYDRATE_TIMEOUT });
    await page.getByText('Meter Gen').first().click();
    await expect(page.getByTestId('stat-engine-hours')).toHaveText('3.0');

    await page.getByTestId('detail-edit-action').click();
    await expect(page.getByTestId('input-generator-meter')).toHaveValue('');
    await page.getByTestId('input-generator-meter').fill('abc');
    await page.getByTestId('save-generator').click();
    await expect(visibleText(page, /Enter the meter reading as a number/).first()).toBeVisible();
    await page.getByTestId('input-generator-meter').fill('150');
    await page.getByTestId('save-generator').click();

    await expect(page.getByTestId('stat-engine-hours')).toHaveText('150.0');
    await expect(page.getByTestId('detail-tab-sessions')).toContainText('1');
    const generator = await page.evaluate(() => JSON.parse(localStorage.getItem('@generators') || '[]')[0]);
    expect(generator).toMatchObject({ hoursOffset: 147, syncStatus: 'pending' });

    // A new service task starts counting from the meter, not from the recorded sessions
    await openMaintenanceTab(page);
    await page.getByTestId('detail-add-maintenance').click();
    await page.getByTestId('input-maintenance-title').fill('Oil change');
    await page.getByTestId('input-maintenance-hours').fill('50');
    await page.getByTestId('save-maintenance').click();
    await expect(visibleText(page, '50 h left').first()).toBeVisible();

    // The form shows the reading back; clearing it returns to the recorded hours
    await page.getByTestId('detail-edit-action').click();
    await expect(page.getByTestId('input-generator-meter')).toHaveValue('150');
    await page.getByTestId('input-generator-meter').fill('');
    await page.getByTestId('save-generator').click();
    await expect(page.getByTestId('stat-engine-hours')).toHaveText('3.0');
  });
});
