import type { Finding } from './finding.ts';

const EMOJI = /\p{Emoji_Presentation}|\p{Extended_Pictographic}\u{FE0F}|\u{20E3}/u;

export function containsBinaryData(content: Buffer): boolean {
  return content.subarray(0, 8000).includes(0);
}

export function findEmoji(location: string, text: string): Finding[] {
  return text
    .split('\n')
    .flatMap((line, index) =>
      EMOJI.test(line)
        ? [{ location: `${location}:${index + 1}`, message: 'emoji not allowed' }]
        : [],
    );
}
