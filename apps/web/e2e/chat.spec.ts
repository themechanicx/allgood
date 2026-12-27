import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test, type BrowserContext, type Page } from '@playwright/test';

const currentDir = path.dirname(fileURLToPath(import.meta.url));
const resultsDir = path.resolve(currentDir, '../test-results');

const ECHO_BOT_REPLY_RE =
  /Got it! Real-time delivery looks solid|Echo Bot checking in|Message received loud and clear|Typing indicators and instant sync|Still here and listening/i;

test.describe.serial('Relay Phase 1 E2E', () => {
  let contextA: BrowserContext;
  let contextB: BrowserContext;
  let pageA: Page;
  let pageB: Page;
  let friendLoginUrl = '';

  test.beforeAll(async ({ browser }) => {
    fs.mkdirSync(resultsDir, { recursive: true });

    contextA = await browser.newContext({
      viewport: { width: 1280, height: 800 },
      colorScheme: 'light',
    });
    contextB = await browser.newContext({
      viewport: { width: 1280, height: 800 },
      colorScheme: 'dark',
    });

    pageA = await contextA.newPage();
    pageB = await contextB.newPage();
  });

  test.afterAll(async () => {
    await contextA?.close();
    await contextB?.close();
  });

  test('two isolated browser contexts chat in real time with read receipts and screenshots', async () => {
    // Context A (light): landing page screenshot + start demo session.
    await pageA.goto('/');
    const tryDemoBtnA = pageA.getByRole('button', { name: 'Try Interactive Demo' });
    await expect(tryDemoBtnA).toBeVisible();
    await pageA.screenshot({
      path: path.join(resultsDir, 'landing-light.png'),
      fullPage: true,
    });

    // Context B (dark): landing page screenshot.
    await pageB.goto('/');
    await expect(pageB.getByRole('button', { name: 'Try Interactive Demo' })).toBeVisible();
    await expect(pageB.locator('html')).toHaveClass(/dark/);
    await pageB.screenshot({
      path: path.join(resultsDir, 'landing-dark.png'),
      fullPage: true,
    });

    // Context A clicks Try Interactive Demo and reads the single-use friend URL.
    await tryDemoBtnA.click();
    await expect(pageA).toHaveURL(/\/chat/);
    const bannerA = pageA.getByRole('region', { name: 'Demo session' });
    await expect(bannerA).toBeVisible();
    const rawFriendUrl = await bannerA.getAttribute('data-friend-url');
    expect(rawFriendUrl).toBeTruthy();
    friendLoginUrl = rawFriendUrl!;

    // Context B opens friendLoginUrl in its own isolated context (full cookie flow).
    await pageB.goto(friendLoginUrl);
    await expect(pageB).toHaveURL(/\/chat/);
    const bannerB = pageB.getByRole('region', { name: 'Demo session' });
    await expect(bannerB).toContainText('Demo Friend');
    await expect(pageB.locator('html')).toHaveClass(/dark/);

    // Both contexts open the 1:1 direct chat.
    const convListB = pageB.getByRole('navigation', { name: 'Conversations' });
    await convListB.getByRole('link', { name: /You \(demo\)/ }).click();
    await expect(pageB).toHaveURL(/\/chat\/[a-f0-9]+/i);
    const composerB = pageB.getByRole('textbox', { name: 'Message' });
    await expect(composerB).toBeEnabled();

    const convListA = pageA.getByRole('navigation', { name: 'Conversations' });
    await convListA.getByRole('link', { name: /Demo Friend/ }).click();
    await expect(pageA).toHaveURL(/\/chat\/[a-f0-9]+/i);
    const composerA = pageA.getByRole('textbox', { name: 'Message' });
    await expect(composerA).toBeEnabled();

    // Wait for both sockets to connect and join the conversation room (mutually visible as Online).
    await expect(pageA.locator('main header p', { hasText: /^Online$/ })).toBeVisible();
    await expect(pageB.locator('main header p', { hasText: /^Online$/ })).toBeVisible();

    // Context A sends a message; Context B receives it live and triggers Read receipt.
    const msgText = 'hello from A';
    await composerA.fill(msgText);
    await composerA.press('Enter');

    const incomingInB = pageB.locator('main').getByText(msgText, { exact: true });
    await expect(incomingInB).toBeVisible();

    // Ensure Context B window is focused so visibility + focus read-receipt emission triggers.
    await pageB.bringToFront();
    await pageB.evaluate(() => window.dispatchEvent(new Event('focus')));

    const outgoingBubbleA = pageA
      .locator('main div.break-words')
      .filter({ has: pageA.getByText(msgText, { exact: true }) });
    await expect(outgoingBubbleA.getByLabel('Read')).toBeVisible();

    // Desktop light & dark chat screenshots.
    await pageA.screenshot({ path: path.join(resultsDir, 'chat-light.png') });
    await pageB.screenshot({ path: path.join(resultsDir, 'chat-dark.png') });

    // Responsive mobile single-pane chat screenshot (390x844).
    await pageA.setViewportSize({ width: 390, height: 844 });
    await expect(pageA.locator('aside')).toBeHidden();
    await expect(pageA.locator('main')).toBeVisible();
    await pageA.screenshot({ path: path.join(resultsDir, 'chat-mobile.png') });

    // Restore desktop viewport for subsequent test in this context.
    await pageA.setViewportSize({ width: 1280, height: 800 });
    await expect(pageA.locator('aside')).toBeVisible();
  });

  test('reusing the consumed friend invite link shows already used or expired UI', async ({
    browser,
  }) => {
    expect(friendLoginUrl).toBeTruthy();

    const contextC = await browser.newContext({
      viewport: { width: 1280, height: 800 },
      colorScheme: 'light',
    });
    try {
      const pageC = await contextC.newPage();
      await pageC.goto(friendLoginUrl);
      await expect(pageC.getByRole('heading', { name: /already used or expired/i })).toBeVisible();
    } finally {
      await contextC.close();
    }
  });

  test('switching to Demo Team and sending a message receives an Echo Bot reply', async () => {
    const convListA = pageA.getByRole('navigation', { name: 'Conversations' });
    await convListA.getByRole('link', { name: /Demo Team/ }).click();

    await expect(pageA.locator('main').getByText(/I'm Echo Bot/i)).toBeVisible();
    const composerA = pageA.getByRole('textbox', { name: 'Message' });
    await expect(composerA).toBeEnabled();

    await composerA.fill('ping echo bot');
    await composerA.press('Enter');

    await expect(pageA.locator('main').getByText('ping echo bot', { exact: true })).toBeVisible();
    await expect(pageA.locator('main').getByText(ECHO_BOT_REPLY_RE)).toBeVisible({
      timeout: 15_000,
    });
  });
});
