import { test, expect } from '@playwright/test';

test.describe('Auth E2E', () => {
  test('should register and login', async ({ page }) => {
    await page.goto('/login');

    // Switch to register
    await page.getByText('去注册').click();
    await expect(page.getByTestId('register-form')).toBeVisible();

    const username = `e2e_user_${Date.now()}`;
    await page.getByPlaceholder('请输入用户名').fill(username);
    await page.getByPlaceholder('请输入密码').fill('testpass123');
    await page.getByRole('button', { name: '注册' }).click();

    // Should redirect to chat
    await expect(page).toHaveURL('/');
    await expect(page.getByText('AgentHub IM')).toBeVisible();
  });

  test('should login with existing user', async ({ page }) => {
    await page.goto('/login');
    await expect(page.getByTestId('login-form')).toBeVisible();

    await page.getByPlaceholder('请输入用户名').fill('alice');
    await page.getByPlaceholder('请输入密码').fill('password');
    await page.getByRole('button', { name: '登录' }).click();

    await expect(page).toHaveURL('/');
    await expect(page.getByText('AgentHub IM')).toBeVisible();
  });
});
