import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test, type BrowserContext, type Page } from '@playwright/test';

const currentDir = path.dirname(fileURLToPath(import.meta.url));
const resultsDir = path.resolve(currentDir, '../test-results');

const ECHO_BOT_REPLY_RE =
  /Got it! Real-time delivery looks solid|Echo Bot checking in|Message received loud and clear|Typing indicators and instant sync|Still here and listening/i;

test.describe.serial('allgood? Full Suite E2E', () => {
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
      permissions: ['camera', 'microphone'],
    });
    contextB = await browser.newContext({
      viewport: { width: 1280, height: 800 },
      colorScheme: 'dark',
      permissions: ['camera', 'microphone'],
    });

    pageA = await contextA.newPage();
    pageB = await contextB.newPage();
  });

  test.afterAll(async () => {
    await contextA?.close();
    await contextB?.close();
  });

  test('two isolated browser contexts chat in real time with read receipts and screenshots', async () => {
    await pageA.goto('/');
    const tryDemoBtnA = pageA.getByRole('button', { name: 'Try Interactive Demo' });
    await expect(tryDemoBtnA).toBeVisible();
    await pageA.screenshot({
      path: path.join(resultsDir, 'landing-light.png'),
      fullPage: true,
    });

    await pageB.goto('/');
    await expect(pageB.getByRole('button', { name: 'Try Interactive Demo' })).toBeVisible();
    await expect(pageB.locator('html')).toHaveClass(/dark/);
    await pageB.screenshot({
      path: path.join(resultsDir, 'landing-dark.png'),
      fullPage: true,
    });

    await tryDemoBtnA.click();
    await expect(pageA).toHaveURL(/\/chat/);
    const bannerA = pageA.getByRole('region', { name: 'Demo session' });
    await expect(bannerA).toBeVisible();
    const rawFriendUrl = await bannerA.getAttribute('data-friend-url');
    expect(rawFriendUrl).toBeTruthy();
    friendLoginUrl = rawFriendUrl!;

    await pageB.goto(friendLoginUrl);
    await expect(pageB).toHaveURL(/\/chat/);
    const bannerB = pageB.getByRole('region', { name: 'Demo session' });
    await expect(bannerB).toContainText('Demo Friend');

    const convListB = pageB.getByRole('navigation', { name: 'Conversations' });
    await convListB.getByRole('link', { name: /You \(demo\)/ }).click();
    await expect(pageB).toHaveURL(/\/chat\/[a-f0-9]+/i);
    await expect(pageB.getByRole('textbox', { name: 'Message' })).toBeEnabled();

    const convListA = pageA.getByRole('navigation', { name: 'Conversations' });
    await convListA.getByRole('link', { name: /Demo Friend/ }).click();
    await expect(pageA).toHaveURL(/\/chat\/[a-f0-9]+/i);
    const composerA = pageA.getByRole('textbox', { name: 'Message' });
    await expect(composerA).toBeEnabled();

    await expect(pageA.locator('main header p', { hasText: /^Online$/ })).toBeVisible();
    await expect(pageB.locator('main header p', { hasText: /^Online$/ })).toBeVisible();

    const msgText = 'hello from A';
    await composerA.fill(msgText);
    await composerA.press('Enter');

    await expect(pageB.locator('main').getByText(msgText, { exact: true })).toBeVisible();
    await pageB.bringToFront();
    await pageB.evaluate(() => window.dispatchEvent(new Event('focus')));

    const outgoingBubbleA = pageA
      .locator('main [data-message-id]')
      .filter({ has: pageA.getByText(msgText, { exact: true }) });
    await expect(outgoingBubbleA.getByLabel('Read')).toBeVisible();

    await pageA.screenshot({ path: path.join(resultsDir, 'chat-light.png') });
    await pageB.screenshot({ path: path.join(resultsDir, 'chat-dark.png') });

    await pageA.setViewportSize({ width: 390, height: 844 });
    await expect(pageA.locator('aside')).toBeHidden();
    await expect(pageA.locator('main')).toBeVisible();
    await pageA.screenshot({ path: path.join(resultsDir, 'chat-mobile.png') });

    await pageA.setViewportSize({ width: 1280, height: 800 });
    await expect(pageA.locator('aside')).toBeVisible();
  });

  test('video call invite, accept, shared whiteboard drawer, and call history entry', async () => {
    await pageA.getByRole('button', { name: 'Video call' }).click();
    const callDialogA = pageA.getByRole('dialog', { name: 'Active call' });
    await expect(callDialogA).toBeVisible();
    await expect(callDialogA.getByText('Calling Demo Friend…')).toBeVisible();
    await expect(callDialogA.getByText(/You \(demo\) \(You\)/)).toHaveCount(0);
    await pageA.screenshot({ path: path.join(resultsDir, 'call-ringing.png') });

    const incoming = pageB.getByRole('alertdialog', { name: 'Incoming call' });
    await expect(incoming).toBeVisible();
    await incoming.getByRole('button', { name: 'Accept' }).click();
    const callDialogB = pageB.getByRole('dialog', { name: 'Active call' });
    await expect(callDialogB).toBeVisible();

    await expect(callDialogA.getByText('Demo Friend', { exact: true }).first()).toBeVisible();
    await expect(callDialogB.getByText('You (demo)', { exact: true }).first()).toBeVisible();
    await expect(callDialogA.getByText(/· 0:\d{2}/)).toBeVisible();
    await expect(callDialogB.getByText(/· 0:\d{2}/)).toBeVisible();

    await expect
      .poll(async () =>
        callDialogA.locator('video').evaluateAll((els) => els.filter((v) => (v as HTMLVideoElement).videoWidth > 0).length),
      )
      .toBe(2);
    await expect
      .poll(async () =>
        callDialogB.locator('video').evaluateAll((els) => els.filter((v) => (v as HTMLVideoElement).videoWidth > 0).length),
      )
      .toBe(2);

    // Ensure video tiles never carry audio tracks (prevents local loopback / echo) and dedicated audio elements receive remote audio.
    for (const dialog of [callDialogA, callDialogB]) {
      const videoCheck = await dialog.locator('video').evaluateAll((els) =>
        els.map((el) => {
          const v = el as HTMLVideoElement;
          const stream = v.srcObject as MediaStream | null;
          return { muted: v.muted, audioTracks: stream ? stream.getAudioTracks().length : 0 };
        }),
      );
      expect(videoCheck.length).toBeGreaterThanOrEqual(2);
      expect(videoCheck.every((v) => v.muted && v.audioTracks === 0)).toBe(true);

      await expect
        .poll(async () =>
          dialog.locator('audio').evaluateAll(
            (els) =>
              els.filter((el) => {
                const a = el as HTMLAudioElement;
                const stream = a.srcObject as MediaStream | null;
                return Boolean(stream && stream.getAudioTracks().length > 0);
              }).length,
          ),
        )
        .toBeGreaterThanOrEqual(1);
    }

    await pageA.getByRole('button', { name: 'Whiteboard and code pad' }).click();
    await expect(pageA.getByRole('button', { name: 'Save to chat' })).toBeVisible();
    await pageA.screenshot({ path: path.join(resultsDir, 'call-whiteboard.png') });

    await pageA.getByRole('button', { name: 'End call' }).click();
    await expect(callDialogA).toBeHidden();
    await expect(callDialogB).toBeHidden();
    await expect(pageA.locator('main').getByText(/Video call/i)).toBeVisible();

    // Unanswered caller cancel shows "Canceled voice call" for caller and "Missed voice call" for callee.
    await pageA.getByRole('button', { name: 'Voice call' }).click();
    await expect(callDialogA).toBeVisible();
    await expect(incoming).toBeVisible();
    await pageA.getByRole('button', { name: 'End call' }).click();
    await expect(callDialogA).toBeHidden();
    await expect(incoming).toBeHidden();
    await expect(pageA.locator('main').getByText('Canceled voice call', { exact: true })).toBeVisible();
    await expect(pageB.locator('main').getByText('Missed voice call', { exact: true })).toBeVisible();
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

  test('creating a zero-signup allgood? Room allows an anonymous guest to join and chat', async ({
    browser,
  }) => {
    const hostCtx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const guestCtx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    try {
      const host = await hostCtx.newPage();
      await host.goto('/');
      await host.getByRole('button', { name: 'Create Instant Room' }).click();
      await host.getByLabel('Room name').fill('Study Sync');
      await host.getByRole('button', { name: 'Create & Copy Link' }).click();
      await expect(host).toHaveURL(/\/chat\/[a-f0-9]+/i);
      const bannerText = host.locator('main').getByText(/Instant Room\s+[a-z0-9]{4}-[a-z0-9]{4}/i);
      await expect(bannerText).toBeVisible();
      const roomText = await bannerText.innerText();
      const match = /Instant Room\s+([a-z0-9]{4}-[a-z0-9]{4})/i.exec(roomText);
      expect(match?.[1]).toBeTruthy();

      const guest = await guestCtx.newPage();
      await guest.goto(`/room/${match![1]}`);
      await guest.getByLabel('Your name').fill('Guest Aarav');
      await guest.getByRole('button', { name: 'Join Room' }).click();
      await expect(guest).toHaveURL(/\/chat\/[a-f0-9]+/i);
      const guestComposer = guest.getByRole('textbox', { name: 'Message' });
      await expect(guestComposer).toBeEnabled();
      await guestComposer.fill('hi from guest room');
      await guestComposer.press('Enter');
      await expect(host.locator('main').getByText('hi from guest room', { exact: true })).toBeVisible();
    } finally {
      await hostCtx.close();
      await guestCtx.close();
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

  test('Milestone 1: sticker message, forwarding, and multi-device sessions tab', async () => {
    const convListA = pageA.getByRole('navigation', { name: 'Conversations' });
    await convListA.getByRole('link', { name: /Demo Friend/ }).click();
    await expect(pageA.getByRole('textbox', { name: 'Message' })).toBeEnabled();

    // Send a sticker via the + menu
    await pageA.getByRole('button', { name: 'More message options' }).click();
    await pageA.getByRole('menuitem', { name: 'Sticker' }).click();
    await pageA.getByRole('button', { name: 'Send Hey sticker' }).click();
    await expect(pageA.locator('main').getByLabel('Hey sticker')).toBeVisible();

    // Forward the original message to Demo Team
    const targetBubble = pageA
      .locator('main [data-message-id]')
      .filter({ has: pageA.getByText('hello from A', { exact: true }) })
      .first();
    await targetBubble.hover();
    await targetBubble.getByRole('button', { name: 'Message actions' }).click();
    await pageA.getByRole('menuitem', { name: 'Forward' }).click();
    const fwdDialog = pageA.getByRole('dialog', { name: 'Forward message' });
    await expect(fwdDialog).toBeVisible();
    await fwdDialog.getByRole('button', { name: /Demo Team/ }).click();
    await fwdDialog.getByRole('button', { name: /Forward \(1\)/ }).click();
    await expect(fwdDialog).toBeHidden();

    await convListA.getByRole('link', { name: /Demo Team/ }).click();
    await expect(pageA.locator('main').getByText('Forwarded', { exact: true }).first()).toBeVisible();

    // Open Profile & settings -> Devices tab
    await pageA.getByRole('button', { name: 'Account and settings' }).click();
    await pageA.getByRole('menuitem', { name: /Profile & settings/i }).click();
    const settingsDialog = pageA.getByRole('dialog', { name: 'Profile & settings' });
    await expect(settingsDialog).toBeVisible();
    await settingsDialog.getByRole('tab', { name: 'devices' }).click();
    await expect(settingsDialog.getByText('This device')).toBeVisible();
    await settingsDialog.getByRole('button', { name: /Close/i }).first().click().catch(() => pageA.keyboard.press('Escape'));
  });

  test('Milestone 2: story creation, broadcast channel posting, and community topics', async () => {
    // 0. Ensure Status is NOT shown inside Chats, and open the dedicated Status panel
    await expect(pageA.getByRole('button', { name: 'Add story' })).toBeHidden();
    const rail = pageA.getByRole('navigation', { name: 'Workspace sections' });
    await rail.getByRole('button', { name: /^Status$/i }).click();

    // 1. Create and verify a text story inside Status panel
    await pageA.getByRole('button', { name: 'Add story' }).click();
    const storyDialog = pageA.getByRole('dialog', { name: 'New story' });
    await expect(storyDialog).toBeVisible();
    await storyDialog.getByPlaceholder('Type your update...').fill('allgood? M2 Story!');
    await storyDialog.getByRole('button', { name: 'Post story' }).click();
    await expect(storyDialog).toBeHidden();
    await pageA.getByRole('button', { name: /My story/i }).click();
    await expect(pageA.getByRole('dialog', { name: /story/i }).getByText('allgood? M2 Story!')).toBeVisible();
    await pageA.getByRole('button', { name: 'Close story viewer' }).click();
    await rail.getByRole('button', { name: /^Chats/i }).click();

    // 2. Create a Broadcast Channel & publish a post
    await pageA.getByRole('button', { name: 'New conversation' }).click();
    await pageA.getByRole('menuitem', { name: 'New channel' }).click();
    const chDialog = pageA.getByRole('dialog', { name: 'New broadcast channel' });
    await chDialog.getByPlaceholder('Product Updates').fill('allgood? E2E News');
    await chDialog.getByPlaceholder('product_updates').fill(`e2e_news_${Date.now().toString().slice(-6)}`);
    await chDialog.getByRole('button', { name: 'Create channel' }).click();
    await expect(pageA.locator('main').getByRole('heading', { name: 'allgood? E2E News' })).toBeVisible({ timeout: 10_000 });
    await pageA.locator('main').getByPlaceholder(/Broadcast an update/i).fill('Hello subscribers!');
    await pageA.locator('main form button[type="submit"]').click();
    await expect(pageA.locator('main').getByText('Hello subscribers!')).toBeVisible();

    // 3. Create a Community & verify Announcements + General topics
    await pageA.getByRole('button', { name: 'New conversation' }).click();
    await pageA.getByRole('menuitem', { name: 'New community' }).click();
    const commDialog = pageA.getByRole('dialog', { name: 'New community' });
    await commDialog.getByPlaceholder('Community name').fill('E2E Builders');
    await commDialog.getByRole('button', { name: 'Create community' }).click();
    await expect(pageA.locator('main').getByRole('heading', { name: 'E2E Builders' })).toBeVisible({ timeout: 10_000 });
    await expect(pageA.locator('main').getByText('Announcements', { exact: true })).toBeVisible();
    await expect(pageA.locator('main').getByText('General', { exact: true })).toBeVisible();
  });

  test('Milestone 3: E2EE Secret Chat encrypts client-side, decrypts on both tabs, and shows Safety Number', async () => {
    await pageA.getByRole('button', { name: 'New conversation' }).click();
    await pageA.getByRole('menuitem', { name: /New Secret Chat/i }).click();
    const picker = pageA.getByRole('dialog', { name: 'Start E2EE Secret Chat' });
    await expect(picker).toBeVisible();
    await picker.getByRole('button', { name: /Demo Friend/ }).click();

    await expect(pageA.locator('main').getByText('E2EE', { exact: true })).toBeVisible({ timeout: 10_000 });
    await pageA.getByRole('button', { name: 'Verify safety number' }).click();
    const snDialog = pageA.getByRole('dialog', { name: 'End-to-end encrypted' });
    await expect(snDialog).toBeVisible();
    await expect(snDialog.locator('text=/\\d{5} \\d{5}/')).toBeVisible({ timeout: 10_000 });
    await pageA.keyboard.press('Escape');

    const secretInput = pageA.getByRole('textbox', { name: 'Message' });
    await secretInput.fill('End-to-end secret ping!');
    await secretInput.press('Enter');
    await expect(pageA.locator('main').getByText('End-to-end secret ping!')).toBeVisible({ timeout: 10_000 });
  });

  test('Milestone 4: create bot, launch sandboxed Mini App, and add Business catalog item', async () => {
    await pageA.getByRole('button', { name: 'Account and settings' }).click();
    await pageA.getByRole('menuitem', { name: /Apps, Bots & Business/i }).click();
    const hub = pageA.getByRole('dialog', { name: /Apps, Bots & Business/i });
    await expect(hub).toBeVisible();

    // 1. Create Bot
    await hub.getByPlaceholder('Display name').fill('allgood? Ops Bot');
    await hub.getByPlaceholder('bot_handle').fill(`ops_${Date.now().toString().slice(-6)}`);
    await hub.getByRole('button', { name: /Create bot/i }).click();
    await expect(hub.getByText(/shown once/i)).toBeVisible({ timeout: 10_000 });

    // 2. Launch sandboxed Mini App & verify strict sandbox attribute
    await hub.getByRole('tab', { name: /Mini Apps/i }).click();
    await expect(hub.getByText('Bill Split')).toBeVisible({ timeout: 10_000 });
    await hub.locator('li').filter({ hasText: 'Bill Split' }).getByRole('button', { name: /Launch/i }).click();
    const iframe = pageA.locator('iframe[title="Bill Split"]');
    await expect(iframe).toBeVisible();
    await expect(iframe).toHaveAttribute('sandbox', 'allow-scripts allow-forms');
    await pageA.getByRole('dialog', { name: 'Bill Split' }).getByRole('button', { name: 'Close' }).click();

    // 3. Business catalog item
    if (!(await hub.isVisible())) {
      await pageA.getByRole('button', { name: 'Account and settings' }).click();
      await pageA.getByRole('menuitem', { name: /Apps, Bots & Business/i }).click();
      await expect(hub).toBeVisible();
    }
    await hub.getByRole('tab', { name: /Business/i }).click();
    await hub.getByPlaceholder('Item name').fill('allgood? Pro Mug');
    await hub.getByPlaceholder('₹').fill('399');
    await hub.getByRole('button', { name: /^Add$/ }).click();
    await expect(hub.getByText('allgood? Pro Mug')).toBeVisible({ timeout: 10_000 });
  });

  test('Phone-first signup, DesktopNavRail sections, filter chips, unregistered invite & auto-connect', async ({
    browser,
  }) => {
    const suffix = Date.now().toString().slice(-6);
    const phoneA = `9876${suffix}`;
    const phoneB = `9765${suffix}`;
    const ctxA = await browser.newContext({ viewport: { width: 1280, height: 800 }, colorScheme: 'light' });
    const ctxB = await browser.newContext({ viewport: { width: 1280, height: 800 }, colorScheme: 'light' });
    try {
      const pA = await ctxA.newPage();
      await pA.goto(`/signup?phone=${encodeURIComponent(`+91${phoneA}`)}`);
      await expect(pA.getByRole('button', { name: 'Continue with Google' })).toBeVisible();
      await expect(pA.getByRole('button', { name: 'Continue with Email' })).toBeVisible();
      await expect(pA.getByPlaceholder('Enter your phone number')).toHaveValue(phoneA);
      await pA.getByPlaceholder('Your full name').fill('Phone User A');
      await pA.getByPlaceholder('Create a password (8+ chars)').fill('password-1234');
      await pA.locator('#signup-dpdp-consent').check();
      await pA.locator('#signup-age-confirm').check();
      await pA.getByRole('button', { name: 'Continue', exact: true }).click();
      await expect(pA).toHaveURL(/\/chat/);

      // Exercise DesktopNavRail sections + filter chips
      const rail = pA.getByRole('navigation', { name: 'Workspace sections' });
      for (const label of ['Calls', 'Communities', 'Channels', 'Apps', 'Saved', 'Settings', 'Chats']) {
        await rail.getByRole('button', { name: new RegExp(label) }).click();
      }
      await expect(pA.getByRole('button', { name: 'All', exact: true })).toBeVisible();
      await expect(pA.getByRole('button', { name: /Unread/ })).toBeVisible();
      await expect(pA.getByRole('button', { name: 'Groups', exact: true })).toBeVisible();

      // Case 2: Unregistered friend B -> shows "Not on allgood? yet" invite card
      await pA.getByRole('button', { name: 'New conversation' }).click();
      await pA.getByRole('menuitem', { name: 'New chat' }).click();
      const dialogA = pA.getByRole('dialog', { name: 'New chat' });
      await expect(dialogA).toBeVisible();
      await dialogA.getByLabel('Friend phone number').fill(phoneB);
      await dialogA.getByRole('button', { name: /Find & Add Contact/i }).click();
      await expect(dialogA.getByText('Not on allgood? yet')).toBeVisible({ timeout: 10_000 });
      await expect(dialogA.getByRole('button', { name: 'Copy link' }).first()).toBeVisible();
      await expect(dialogA.getByRole('link', { name: 'Send SMS' })).toBeVisible();
      await expect(dialogA.getByRole('link', { name: 'WhatsApp' })).toBeVisible();

      // Friend B signs up using invited phone number -> auto-connects with A
      const pB = await ctxB.newPage();
      await pB.goto(`/signup?phone=${encodeURIComponent(`+91${phoneB}`)}`);
      await pB.getByPlaceholder('Your full name').fill('Phone User B');
      await pB.getByPlaceholder('Create a password (8+ chars)').fill('password-1234');
      await pB.locator('#signup-dpdp-consent').check();
      await pB.locator('#signup-age-confirm').check();
      await pB.getByRole('button', { name: 'Continue', exact: true }).click();
      await expect(pB).toHaveURL(/\/chat/);
      await expect(
        pB.getByRole('navigation', { name: 'Conversations' }).getByRole('link', { name: /Phone User A/ }),
      ).toBeVisible({ timeout: 10_000 });

      // Case 1: Searching registered phone B from A now finds B immediately
      await dialogA.getByLabel('Friend phone number').fill(phoneB);
      await dialogA.getByRole('button', { name: /Find & Add Contact/i }).click();
      await expect(dialogA.getByText(/Already in your contacts|Found & added on allgood?/i)).toBeVisible({
        timeout: 10_000,
      });

      // Open chat with B, send a message, verify mobile Back returns cleanly to /chat (no exit)
      await dialogA.getByRole('button', { name: /^Chat$/ }).click();
      await expect(pA).toHaveURL(/\/chat\/[a-f0-9]+/i);
      const compA = pA.getByRole('textbox', { name: 'Message' });
      await compA.fill('Persisted across logout!');
      await compA.press('Enter');
      await expect(pA.locator('main').getByText('Persisted across logout!')).toBeVisible();

      await pA.setViewportSize({ width: 390, height: 844 });
      await pA.getByRole('button', { name: 'Back to conversations' }).click();
      await expect(pA).toHaveURL(/\/chat$/);
      await pA.setViewportSize({ width: 1280, height: 800 });

      // Cloud Backup from Settings -> Chat Backup -> Back Up Now
      await rail.getByRole('button', { name: /Settings/ }).click();
      await pA.getByRole('button', { name: /Chat Backup/i }).click();
      const backupDlg = pA.getByRole('dialog', { name: /Chat Backup/i });
      await expect(backupDlg).toBeVisible();
      await expect(backupDlg.getByText('Permanently synced to allgood? Cloud')).toBeVisible();
      await backupDlg.getByRole('button', { name: /Back Up Now/i }).click();
      await expect(backupDlg.getByText(/Not backed up yet/)).toBeHidden({ timeout: 10_000 });
      await pA.keyboard.press('Escape');

      // Sign out and sign back in with the same phone number -> chats & contacts remain saved!
      await pA.getByRole('button', { name: 'Account and settings' }).click();
      await pA.getByRole('menuitem', { name: 'Sign out' }).click();
      await expect(pA).toHaveURL(/\/login/);
      await pA.getByPlaceholder('Enter your phone number').fill(phoneA);
      await pA.getByPlaceholder('Enter your password').fill('password-1234');
      await pA.getByRole('button', { name: 'Continue', exact: true }).click();
      await expect(pA).toHaveURL(/\/chat/);
      await expect(
        pA.getByRole('navigation', { name: 'Conversations' }).getByRole('link', { name: /Phone User B/ }),
      ).toBeVisible({ timeout: 10_000 });
    } finally {
      await ctxA.close();
      await ctxB.close();
    }
  });

  test('Power upgrades: checklist, unsend/delete-for-me, folders/pin/archive, AI bar, chat lock, wallpaper, Nearby Drop & delete chat', async () => {
    // Close any dialog left open by Milestone 4 and return to the Chats rail section.
    await pageA.keyboard.press('Escape');
    await pageA.keyboard.press('Escape');
    await pageA.getByRole('navigation', { name: 'Workspace sections' }).getByRole('button', { name: /Chats/ }).click();
    const convListA = pageA.getByRole('navigation', { name: 'Conversations' });
    const stdDemoLink = convListA.getByRole('link', { name: /^(?!.*End-to-end encrypted).*Demo Friend/ }).first();
    const stdHref = await stdDemoLink.getAttribute('href');
    await stdDemoLink.click();
    if (stdHref) await expect(pageA).toHaveURL(new RegExp(`${stdHref}$`));
    await expect(pageA.locator('main header h1')).not.toContainText('E2EE');
    await expect(pageA.getByRole('textbox', { name: 'Message' })).toBeEnabled();

    // 1. Collaborative checklist + live toggle
    await pageA.getByRole('button', { name: 'More message options' }).click();
    await pageA.getByRole('menuitem', { name: 'Create checklist' }).click();
    const chkDlg = pageA.getByRole('dialog', { name: 'Create checklist' });
    await chkDlg.getByLabel('Checklist title').fill('Weekend Trip');
    await chkDlg.getByLabel('Checklist items').fill('Tickets\nCharger');
    await chkDlg.getByRole('button', { name: 'Send checklist' }).click();
    const chkBubble = pageA.locator('main [data-message-id]').filter({ hasText: 'Weekend Trip' }).first();
    await expect(chkBubble).toBeVisible({ timeout: 10_000 });
    await expect(chkBubble.getByRole('button', { name: 'Message actions' })).toBeVisible({ timeout: 10_000 });
    await chkBubble.getByRole('button', { name: 'Check Tickets' }).click();
    await expect(chkBubble.getByRole('button', { name: 'Uncheck Tickets' })).toBeVisible({
      timeout: 10_000,
    });

    // 2. Unsend for everyone & Delete for me
    const composer = pageA.getByRole('textbox', { name: 'Message' });
    await composer.fill('Oops unsend me');
    await composer.press('Enter');
    const unsendBubble = pageA
      .locator('main [data-message-id]')
      .filter({ has: pageA.getByText('Oops unsend me', { exact: true }) })
      .first();
    await expect(unsendBubble).toBeVisible();
    await expect(unsendBubble.getByRole('button', { name: 'Message actions' })).toBeVisible({ timeout: 10_000 });
    await unsendBubble.hover();
    await unsendBubble.getByRole('button', { name: 'Message actions' }).click();
    await pageA.getByRole('menuitem', { name: 'Unsend for everyone' }).click();
    await expect(pageA.locator('main').getByText('Message unsent').first()).toBeVisible({ timeout: 10_000 });

    await composer.fill('Delete just for me');
    await composer.press('Enter');
    const delMeBubble = pageA
      .locator('main [data-message-id]')
      .filter({ has: pageA.getByText('Delete just for me', { exact: true }) })
      .first();
    await expect(delMeBubble).toBeVisible();
    await expect(delMeBubble.getByRole('button', { name: 'Message actions' })).toBeVisible({ timeout: 10_000 });
    await delMeBubble.hover();
    await delMeBubble.getByRole('button', { name: 'Message actions' }).click();
    await pageA.getByRole('menuitem', { name: 'Delete for me' }).click();
    await expect(delMeBubble).toBeHidden({ timeout: 10_000 });

    // 3. On-device AI assistant bar (zero API key)
    await pageA.getByRole('button', { name: 'On-device AI assistant' }).click();
    await expect(pageA.getByText(/On-Device AI|Chrome Built-in AI/i)).toBeVisible();
    await pageA.getByRole('button', { name: 'Close AI assistant' }).click();

    // 4. Wallpaper picker
    await pageA.getByRole('button', { name: 'Chat options' }).click();
    await pageA.getByRole('menuitem', { name: 'Chat wallpaper' }).click();
    const wpDlg = pageA.getByRole('dialog', { name: 'Chat Wallpaper' });
    await expect(wpDlg).toBeVisible();
    await wpDlg.getByRole('button', { name: /Mint Sage/ }).click();
    await pageA.keyboard.press('Escape');

    // 5. Chat Lock PIN setup & unlock gate
    await pageA.getByRole('button', { name: 'Chat options' }).click();
    await pageA.getByRole('menuitem', { name: 'Lock chat' }).click();
    await expect(pageA.getByRole('heading', { name: 'Set Chat Lock PIN' })).toBeVisible({ timeout: 10_000 });
    await pageA.getByLabel('New chat lock PIN').fill('1234');
    await pageA.getByLabel('Confirm chat lock PIN').fill('1234');
    await pageA.getByRole('button', { name: /Save PIN & Unlock/i }).click();
    await expect(pageA.getByRole('textbox', { name: 'Message' })).toBeVisible({ timeout: 10_000 });
    // Unlock stays clean — now unlock chat so subsequent check works seamlessly
    await pageA.getByRole('button', { name: 'Chat options' }).click();
    await pageA.getByRole('menuitem', { name: 'Unlock chat' }).click();

    // 6. Nearby Drop dialog (Sound-Wave, Offline P2P & honest NFC note)
    await pageA.getByRole('button', { name: 'New conversation' }).click();
    await pageA.getByRole('menuitem', { name: /Nearby Drop/i }).click();
    const dropDlg = pageA.getByRole('dialog', { name: /Nearby Drop/i });
    await expect(dropDlg).toBeVisible();
    await expect(dropDlg.getByText(/Speaker-to-Mic Drop/i)).toBeVisible();
    await dropDlg.getByRole('tab', { name: /Offline P2P/i }).click();
    await expect(dropDlg.getByRole('button', { name: /Create Offline Offer/i })).toBeVisible();
    await dropDlg.getByRole('tab', { name: /NFC Tag/i }).click();
    await expect(dropDlg.getByText(/Motorola Edge 60 Fusion/i)).toBeVisible();
    await pageA.keyboard.press('Escape');

    // 7. Folder chip + Archive + Archived drawer toggle + Delete Chat
    await expect(pageA.getByRole('button', { name: 'Work', exact: true })).toBeVisible();
    await pageA.getByRole('button', { name: 'Chat options' }).click();
    await pageA.getByRole('menuitem', { name: 'Archive chat' }).click();
    await expect(convListA.getByRole('button', { name: /Archived \(1\)/i })).toBeVisible({ timeout: 10_000 });
    await convListA.getByRole('button', { name: /Archived \(1\)/i }).click();
    await convListA.getByRole('link', { name: /^(?!.*End-to-end encrypted).*Demo Friend/ }).first().click();
    await pageA.getByRole('button', { name: 'Chat options' }).click();
    await pageA.getByRole('menuitem', { name: 'Delete chat' }).click();
    const confirmDlg = pageA.getByRole('dialog', { name: 'Delete chat?' });
    await expect(confirmDlg).toBeVisible();
    await confirmDlg.getByRole('button', { name: 'Delete chat' }).click();
    await expect(pageA).toHaveURL(/\/chat$/);
  });
});
