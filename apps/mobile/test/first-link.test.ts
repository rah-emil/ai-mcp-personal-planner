import { describe, expect, it } from 'vitest';

import { firstLink } from '@/components/first-link';

describe('firstLink', () => {
  it('finds the address without the punctuation around it', () => {
    expect(firstLink('Готово (https://www.example.com/pull/7?tab=files), проверьте.')).toEqual({
      url: 'https://www.example.com/pull/7?tab=files',
      host: 'example.com',
    });
    expect(firstLink('See https://example.com.')).toEqual({
      url: 'https://example.com',
      host: 'example.com',
    });
  });

  it('names the site the link really leads to', () => {
    expect(firstLink('https://bank.example@evil.example/login')?.host).toBe('evil.example');
  });

  it('ignores everything that is not a web address', () => {
    expect(firstLink('tel:112, planner://task/1, example.com')).toBeNull();
  });
});
