import { beforeEach, describe, expect, it } from 'vitest';
import {
  clearDraft,
  enqueueOutbox,
  listOutbox,
  loadDraft,
  removeOutbox,
  resetOfflineMemoryForTests,
  saveDraft,
} from './offlineDb';

describe('offlineDb fallback storage', () => {
  beforeEach(() => {
    resetOfflineMemoryForTests();
  });

  it('persists and clears per-conversation drafts', async () => {
    expect(await loadDraft('conv-1')).toBe('');
    await saveDraft('conv-1', 'half-typed message');
    expect(await loadDraft('conv-1')).toBe('half-typed message');
    await clearDraft('conv-1');
    expect(await loadDraft('conv-1')).toBe('');
  });

  it('queues, orders, and removes offline outbox messages', async () => {
    await enqueueOutbox({
      clientId: 'c-2',
      conversationId: 'conv-1',
      payload: { conversationId: 'conv-1', clientId: '00000000-0000-4000-8000-000000000002', text: 'second' },
      createdAt: '2026-12-28T10:00:02.000Z',
    });
    await enqueueOutbox({
      clientId: 'c-1',
      conversationId: 'conv-1',
      payload: { conversationId: 'conv-1', clientId: '00000000-0000-4000-8000-000000000001', text: 'first' },
      createdAt: '2026-12-28T10:00:01.000Z',
    });

    const items = await listOutbox();
    expect(items.map((i) => i.clientId)).toEqual(['c-1', 'c-2']);

    await removeOutbox('c-1');
    const remaining = await listOutbox();
    expect(remaining.map((i) => i.clientId)).toEqual(['c-2']);
  });
});
