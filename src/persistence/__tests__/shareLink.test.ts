import { deflateRawSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { CHALLENGES } from '../../challenges';
import { toChallengeDesign } from '../../challenges/graph';
import { validateDesignPayload } from '../../simulator/engine/designSchema';
import { designFromHash, isShareHash, shareUrl } from '../shareLink';

const design = validateDesignPayload({
  ...toChallengeDesign(CHALLENGES[0].simulation, CHALLENGES[0].simulation.reference),
  note: 'Premissa: 90% de leitura — cabe no cache ✅',
});
const hashOf = (url: string) => new URL(url).hash;
const linkTo = (text: string) => `#desenho=${deflateRawSync(text).toString('base64url')}`;

describe('share link', () => {
  it('brings back the same design, note included', async () => {
    const url = await shareUrl(design, 'http://localhost:3000');
    expect(url.startsWith('http://localhost:3000/simulador#desenho=')).toBe(true);
    expect(isShareHash(hashOf(url))).toBe(true);
    expect(await designFromHash(hashOf(url))).toEqual(design);
  });

  it('keeps every reference design in a link short enough to paste', async () => {
    for (const c of CHALLENGES) {
      const url = await shareUrl(toChallengeDesign(c.simulation, c.simulation.reference), 'http://localhost:3000');
      expect(url.length).toBeLessThan(8000);
    }
  });

  it('refuses a link cut in half', async () => {
    const hash = hashOf(await shareUrl(design, 'http://localhost:3000'));
    await expect(designFromHash(hash.slice(0, hash.length / 2))).rejects.toThrow();
  });

  it.each(['#desenho=', '#desenho=@@@', linkTo('não é JSON'), linkTo('{"version":"2.0"}')])('refuses %s', async (hash) => {
    await expect(designFromHash(hash)).rejects.toThrow();
  });

  it('stops inflating a tiny link that expands to a huge one', async () => {
    const hash = linkTo(' '.repeat(50_000_000));
    expect(hash.length).toBeLessThan(100_000);
    await expect(designFromHash(hash)).rejects.toThrow('FILE_TOO_LARGE');
  });

  it('ignores other fragments', () => {
    expect(isShareHash('')).toBe(false);
    expect(isShareHash('#ajuda')).toBe(false);
  });
});
