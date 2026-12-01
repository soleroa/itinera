import { BadRequestException } from '@nestjs/common';

export const MAX_TEXT_LENGTH = 120;

/** A trimmed, non-empty string of reasonable length, or undefined for anything else. */
export function cleanText(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const text = value.trim();
  return text && text.length <= MAX_TEXT_LENGTH ? text : undefined;
}

/** Like cleanText but rejects with a 400 naming the field. */
export function requireText(value: unknown, field: string): string {
  const text = cleanText(value);
  if (!text) {
    throw new BadRequestException(`${field} is required (text, up to ${MAX_TEXT_LENGTH} characters).`);
  }
  return text;
}

/** The request body must be a JSON object, not null, an array or a primitive. */
export function asObject<T extends object>(body: unknown): Partial<T> {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) {
    throw new BadRequestException('Request body must be a JSON object.');
  }
  return body as Partial<T>;
}
