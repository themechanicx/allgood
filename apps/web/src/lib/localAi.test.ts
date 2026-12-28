import { describe, expect, it } from 'vitest';
import {
  generateSmartRepliesLocally,
  polishDraftLocally,
  summarizeMessagesLocally,
} from './localAi';

describe('localAi (zero-API-key on-device engine)', () => {
  it('summarizes messages into bullets, action items, and questions', () => {
    const res = summarizeMessagesLocally([
      { senderName: 'Aarav', text: 'Hey! Are we still meeting tomorrow at 5 pm?', isOwn: false },
      { senderName: 'You', text: 'Yes, please send me the café location before noon.', isOwn: true },
      { senderName: 'Aarav', text: 'Confirmed, I will bring the project slides too.', isOwn: false },
    ]);
    expect(res.engine).toBe('on-device-nlp');
    expect(res.bullets.length).toBeGreaterThanOrEqual(2);
    expect(res.actionItems.some((a) => /send me|bring/i.test(a))).toBe(true);
    expect(res.questions.some((q) => q.includes('?'))).toBe(true);
  });

  it('generates contextual English and Hinglish smart replies', () => {
    const hinglish = generateSmartRepliesLocally('Bhai kya haal hai?');
    expect(hinglish.length).toBe(3);
    expect(hinglish[0]).toMatch(/badhiya|good/i);

    const thanks = generateSmartRepliesLocally('Thanks a lot for helping!');
    expect(thanks.some((r) => /anytime|welcome|problem|help/i.test(r))).toBe(true);
  });

  it('polishes casual drafts cleanly in clear, polite, and concise modes', () => {
    expect(polishDraftLocally('im reaching soon pls wait', 'clear')).toBe("I'm reaching soon please wait.");
    expect(polishDraftLocally('send the file', 'polite')).toMatch(/please|thanks/i);
    expect(polishDraftLocally('actually i really just wanted to say that we are ready', 'concise')).toBe(
      'We are ready.',
    );
  });
});
