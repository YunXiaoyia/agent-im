import { test, expect } from '@playwright/test';

test.describe('Chat E2E', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/login');
    await page.getByPlaceholder('请输入用户名').fill('alice');
    await page.getByPlaceholder('请输入密码').fill('password');
    await page.getByRole('button', { name: '登录' }).click();
    await expect(page).toHaveURL('/');
  });

  test('should display thread list and select thread', async ({ page }) => {
    await expect(page.getByTestId('thread-list')).toBeVisible();
    // At least one thread should exist from seed
    const firstThread = page.locator('[data-testid="thread-list"] button').first();
    await expect(firstThread).toBeVisible();
    await firstThread.click();
    await expect(page.getByTestId('message-list')).toBeVisible();
  });

  test('should send a message', async ({ page }) => {
    const firstThread = page.locator('[data-testid="thread-list"] button').first();
    await firstThread.click();

    const input = page.getByTestId('message-input');
    await input.fill('Hello from E2E test');
    await page.getByTestId('send-btn').click();

    await expect(page.getByText('Hello from E2E test')).toBeVisible();
  });

  test('should show @mention popup', async ({ page }) => {
    const firstThread = page.locator('[data-testid="thread-list"] button').first();
    await firstThread.click();

    const input = page.getByTestId('message-input');
    await input.fill('@');

    await expect(page.getByTestId('mention-popup')).toBeVisible();
  });

  test('should create new thread', async ({ page }) => {
    await page.getByTestId('new-thread-btn').click();
    await expect(page.getByText('创建新会话')).toBeVisible();

    // Select a user
    await page.locator('label:has-text("bob") input[type="checkbox"]').check();
    await page.getByRole('button', { name: '创建' }).click();

    // Thread list should update
    await expect(page.getByTestId('thread-list')).toBeVisible();
  });
});
