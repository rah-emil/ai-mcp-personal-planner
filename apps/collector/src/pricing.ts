import type { Tokens } from './sources/source.ts';

/**
 * API list prices in USD per million tokens, checked on 2026-12-23:
 * https://platform.claude.com/docs/en/about-claude/pricing
 * https://developers.openai.com/api/docs/pricing
 *
 * They turn different kinds of tokens into one comparable number. On a
 * subscription this is not what you pay.
 */
type Rates = [input: number, write: number, writeLong: number, read: number, output: number];
interface Price {
  rates: Rates;
  /** Prices for the whole request once its prompt is longer than `over`. */
  long?: { over: number; rates: Rates };
}

const openai = (rates: Rates): Price => ({
  rates,
  long: {
    over: 272_000,
    rates: [rates[0] * 2, rates[1] * 2, rates[2] * 2, rates[3] * 2, rates[4] * 1.5],
  },
});

const PRICES: Record<string, Price> = {
  'claude-fable-5-2': { rates: [8, 10, 16, 0.2, 40] },
  'claude-fable-5-1': { rates: [10, 12.5, 20, 0.25, 50] },
  'claude-fable-5': { rates: [10, 12.5, 20, 1, 50] },
  'claude-opus-5-6': { rates: [4, 5, 8, 0.2, 20] },
  'claude-opus-5-5': { rates: [4, 5, 8, 0.2, 20] },
  'claude-opus-5': { rates: [5, 6.25, 10, 0.5, 25] },
  'claude-opus-4-8': { rates: [5, 6.25, 10, 0.5, 25] },
  'claude-opus-4-7': { rates: [5, 6.25, 10, 0.5, 25] },
  'claude-opus-4-6': { rates: [5, 6.25, 10, 0.5, 25] },
  'claude-opus-4-5': { rates: [5, 6.25, 10, 0.5, 25] },
  'claude-sonnet-5-6': { rates: [2, 2.5, 4, 0.1, 10] },
  'claude-sonnet-5-5': { rates: [2, 2.5, 4, 0.1, 10] },
  'claude-sonnet-5': { rates: [2, 2.5, 4, 0.2, 10] },
  'claude-sonnet-4-6': { rates: [3, 3.75, 6, 0.3, 15] },
  'claude-sonnet-4-5': { rates: [3, 3.75, 6, 0.3, 15] },
  'claude-haiku-5-5': {
    rates: [0.1, 0.125, 0.2, 0.01, 0.5],
    long: { over: 100_000, rates: [0.5, 0.625, 1, 0.05, 2.5] },
  },
  'claude-haiku-4-5': { rates: [1, 1.25, 2, 0.1, 5] },
  'gpt-6.3-astra': openai([8, 10, 20, 0.4, 40]),
  'gpt-6.2-astra': openai([8, 10, 20, 0.4, 40]),
  'gpt-6.2-sol': openai([2, 2.5, 5, 0.1, 10]),
  'gpt-6.1-sol': openai([2, 2.5, 5, 0.1, 10]),
  'gpt-6.1-terra': openai([1, 1.25, 2.5, 0.05, 5]),
  'gpt-6-astra': openai([10, 12.5, 25, 1, 50]),
  'gpt-6-sol': openai([2, 2.5, 5, 0.2, 10]),
  'gpt-6-luna': openai([0.1, 0.125, 0.25, 0.01, 0.5]),
  'gpt-5.6-sol': openai([5, 6.25, 12.5, 0.5, 30]),
  'gpt-5.6-terra': openai([2, 2.5, 5, 0.2, 12]),
  'gpt-5.6-luna': openai([0.2, 0.25, 0.5, 0.02, 1.2]),
};

/** `null` when the model has no known price: better an honest gap than a guess. */
export function costOf(model: string, tokens: Tokens, factor = 1): number | null {
  // Dated versions and context-size suffixes cost the same as the model itself.
  const price = PRICES[model.replace(/(\[[^\]]+\]|-\d{8}|-\d{4}-\d\d-\d\d)$/, '')];
  if (!price) return null;
  const prompt = tokens.input + tokens.cacheWrite + tokens.cacheRead;
  const [input, write, writeLong, read, output] =
    price.long && prompt > price.long.over ? price.long.rates : price.rates;
  const cost =
    tokens.input * input +
    (tokens.cacheWrite - tokens.cacheWriteLong) * write +
    tokens.cacheWriteLong * writeLong +
    tokens.cacheRead * read +
    tokens.output * output;
  return (cost * factor) / 1_000_000;
}
