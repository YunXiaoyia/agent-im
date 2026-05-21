import { test, expect } from '@playwright/test';

test.describe('Chat E2E', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/login');
    await page.getByPlaceholder('请输入用户名').fill('alice');
    await page.getByPlaceholder('请输入密码').fill('password');
    await page.getByRole('button', { name: '登录' }).click();
    await expect(page).toHaveURL('/');
  });

  async function createThread(page: import('@playwright/test').Page, options: {
    type: 'DIRECT' | 'GROUP';
    name?: string;
    members: string[];
  }) {
    await page.getByTestId('new-thread-btn').click();
    await expect(page.getByText('创建新会话')).toBeVisible();

    if (options.type === 'GROUP') {
      await page.getByRole('radio', { name: '群聊' }).check();
      if (options.name) {
        await page.getByPlaceholder('输入群聊名称').fill(options.name);
      }
    }

    for (const memberName of options.members) {
      await page.getByRole('checkbox', { name: memberName, exact: true }).check();
    }

    await page.getByRole('button', { name: '创建' }).click();
    await expect(page.getByText('创建新会话')).toBeHidden();
    await expect(page.getByTestId('thread-list')).toContainText(options.name || options.members[0]);
  }

  async function openThread(page: import('@playwright/test').Page, name: string) {
    await page.getByTestId('thread-list').getByRole('button').filter({ hasText: name }).first().click();
    await expect(page.getByTestId('message-list')).toBeVisible();
  }

  test('E2E-01 registers, creates a chat, sends Hello World', async ({ page }) => {
    await page.getByRole('button', { name: '退出' }).click();
    await expect(page.getByTestId('login-form')).toBeVisible();

    await page.getByText('去注册').click();
    await expect(page.getByTestId('register-form')).toBeVisible();

    const username = `tt7_user_${Date.now()}`;
    await page.getByPlaceholder('可选').fill('TT7 User');
    await page.getByPlaceholder('请输入用户名').fill(username);
    await page.getByPlaceholder('请输入密码').fill('testpass123');
    await page.getByRole('button', { name: '注册' }).click();

    await expect(page).toHaveURL('/');
    await createThread(page, { type: 'DIRECT', members: ['Bob'] });
    await openThread(page, 'Bob');

    await page.getByTestId('message-input').fill('Hello World');
    await page.getByTestId('send-btn').click();

    await expect(page.getByTestId('message-list').getByText('Hello World').first()).toBeVisible();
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

    await expect(page.getByText('Hello from E2E test').first()).toBeVisible();
  });

  test('should show @mention popup', async ({ page }) => {
    const firstThread = page.locator('[data-testid="thread-list"] button').first();
    await firstThread.click();

    const input = page.getByTestId('message-input');
    await input.fill('@');

    await expect(page.getByTestId('mention-popup')).toBeVisible();
  });

  test('E2E-02 creates direct and group chats with expected members', async ({ page }) => {
    const directText = `direct hello ${Date.now()}`;
    await createThread(page, { type: 'DIRECT', members: ['Bob'] });
    await openThread(page, 'Bob');
    await page.getByTestId('message-input').fill(directText);
    await page.getByTestId('send-btn').click();
    await expect(page.getByTestId('message-list').getByText(directText).first()).toBeVisible();

    const groupName = `TT7 Group ${Date.now()}`;
    await createThread(page, { type: 'GROUP', name: groupName, members: ['Bob', 'Dev Agent'] });
    await openThread(page, groupName);

    await expect(page.getByRole('heading', { name: groupName })).toBeVisible();
    await expect(page.getByText('群聊 · 3 人')).toBeVisible();
  });

  test('E2E-03 supports @mention search and inserts dev mention', async ({ page }) => {
    const groupName = `TT7 Mention ${Date.now()}`;
    await createThread(page, { type: 'GROUP', name: groupName, members: ['Bob', 'Dev Agent'] });
    await openThread(page, groupName);

    const input = page.getByTestId('message-input');
    await input.fill('@');
    await expect(page.getByTestId('mention-popup')).toBeVisible();

    await input.fill('@dev');
    await expect(page.getByTestId('mention-popup')).toContainText('@dev');
    await page.getByTestId('mention-popup').getByRole('button').filter({ hasText: '@dev' }).click();

    await expect(input).toHaveValue('@dev ');
  });

  test('E2E-04 shows typing and distinguishable mock agent response', async ({ page }) => {
    const groupName = `TT7 Mock ${Date.now()}`;
    await createThread(page, { type: 'GROUP', name: groupName, members: ['PM Agent', 'Dev Agent'] });
    await openThread(page, groupName);

    await page.getByTestId('message-input').fill('@dev help');
    await page.getByTestId('send-btn').click();

    await expect(page.getByText(/Dev Agent 正在输入/)).toBeVisible({ timeout: 10000 });
    await expect(page.getByTestId('agent-message').filter({ hasText: 'Dev Agent' }).first()).toBeVisible({ timeout: 30000 });
    await expect(page.getByTestId('agent-message').filter({ hasText: '智能体' }).first()).toBeVisible();
    await expect(page.getByTestId('human-message').filter({ hasText: '@dev help' }).first()).toBeVisible();
  });

  test('E2E-05 triggers PM collaboration and keeps layout usable', async ({ page }) => {
    const groupName = `TT7 PM ${Date.now()}`;
    await createThread(page, { type: 'GROUP', name: groupName, members: ['PM Agent', 'Architect Agent', 'Dev Agent'] });
    await openThread(page, groupName);

    await page.getByTestId('message-input').fill('@pm 请安排登录功能');
    await page.getByTestId('send-btn').click();

    await expect(page.getByTestId('agent-message').filter({ hasText: 'PM Agent' }).first()).toBeVisible({ timeout: 30000 });
    await expect(page.getByTestId('agent-message').filter({ hasText: /Architect Agent|Dev Agent/ }).first()).toBeVisible({ timeout: 30000 });

    const messageBox = await page.getByTestId('message-list').boundingBox();
    const inputBox = await page.getByTestId('message-input').boundingBox();
    expect(messageBox).not.toBeNull();
    expect(inputBox).not.toBeNull();
    expect(inputBox!.y).toBeGreaterThan(messageBox!.y);
  });

  test('E2E-06 refresh restores session, threads, and history', async ({ page }) => {
    const groupName = `TT7 Refresh ${Date.now()}`;
    const message = `refresh survives ${Date.now()}`;
    await createThread(page, { type: 'GROUP', name: groupName, members: ['Bob'] });
    await openThread(page, groupName);

    await page.getByTestId('message-input').fill(message);
    await page.getByTestId('send-btn').click();
    await expect(page.getByTestId('message-list').getByText(message).first()).toBeVisible();

    await page.reload();
    await expect(page).toHaveURL('/');
    await expect(page.getByText('AgentHub IM')).toBeVisible();
    await expect(page.getByTestId('thread-list')).toContainText(groupName);
    await openThread(page, groupName);
    await expect(page.getByTestId('message-list').getByText(message).first()).toBeVisible();
  });
});
