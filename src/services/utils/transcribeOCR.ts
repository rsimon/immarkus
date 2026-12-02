import { v4 as uuidv4 } from 'uuid';
import type {
  EntityMention,
  EntityReference,
  EntityTagAnnotationBody,
  TranscribedBlock,
  TranscriptionAnnotationBody,
  TranscriptionResponseBody
} from '../Types';

interface TranscriptionResponseEntity {

  class: string;
  
  properties: EntityTagAnnotationBody['properties'];
  
  mentions?: EntityMention[];

}

interface TextBlock {

  index: number;

  start: number;

  end: number;

}

// A word (or a single character for Asian languages) with its span in the original text
interface Token { text: string; start: number; end: number }

interface PageText {

  text: string;

  blocks: TextBlock[];

  tokens: Token[];

}

const CJK = '\\p{Script=Han}\\p{Script=Hiragana}\\p{Script=Katakana}';

// Han and Kana: one token per character. Everything else: one token per run of letters/digits.
const TOKEN = new RegExp(`[${CJK}]|(?:(?![${CJK}])[\\p{L}\\p{N}])+`, 'gu');

const tokenize = (text: string): Token[] =>
  [...text.matchAll(TOKEN)].map(m => ({
    text: m[0].normalize('NFKC'),
    start: m.index!,
    end: m.index! + m[0].length
  }));

export const pageTextFromBlocks = (
  blocks: TranscribedBlock[],
  separator = '\n'
): PageText => {
  let text = '';

  const layout = blocks.map((b, index) => {
    if (index > 0) text += separator;
    const start = text.length;
    text += b.content;
    return { index, start, end: text.length };
  });

  return { text, blocks: layout, tokens: tokenize(text) };
}

/** Positions at which the needle's token sequence occurs in the haystack. */
const findSequence = (haystack: Token[], needle: Token[]): number[] => {
  const result: number[] = [];

  for (let i = 0; i + needle.length <= haystack.length; i++) {
    if (needle.every((t, k) => haystack[i + k].text === t.text))
      result.push(i);
  }

  return result;
}

/**
 * Tokens ignore punctuation, so a matched range ends at its last letter. This extends the
 * range over punctuation at its edges, but only if the model's own string had it and the
 * page text has it in the same place.
 */
const withEdgePunctuation = (
  text: string,
  start: number,
  end: number,
  model: string,
  modelTokens: Token[]
): [number, number] => {
  const leading = model.slice(0, modelTokens[0].start).trim();
  const trailing = model.slice(modelTokens[modelTokens.length - 1].end).trim();

  if (leading && start >= leading.length && text.slice(start - leading.length, start) === leading)
    start -= leading.length;

  if (trailing && text.startsWith(trailing, end))
    end += trailing.length;

  return [start, end];
}

/**
 * Returns references for every place where both context and quote match.
 */
export const anchorMention = (page: PageText, mention: EntityMention): EntityReference[] => {
  const quote = tokenize(mention?.quote ?? '');
  const context = tokenize(mention?.context ?? '');

  if (!quote.length || !context.length)
    return [];

  const quoteOffsets = findSequence(context, quote);
  if (quoteOffsets.length === 0) {
    console.warn(`Invalid mention: context does not include quote "${mention.quote}"`);
    return [];
  }

  // Token index of the quote on the page -> token index of the context it was found in
  const hits = new Set<number>();
  for (const contextAt of findSequence(page.tokens, context))
    for (const quoteOffset of quoteOffsets)
      hits.add(contextAt + quoteOffset);

  if (hits.size === 0) {
    console.warn(`Could not find mention on page: "${mention.quote}"`);
    return [];
  }

  return [...hits]
    .sort((a, b) => a - b)
    .flatMap(quoteAt => {
      const [start, end] = withEdgePunctuation(
        page.text,
        page.tokens[quoteAt].start,
        page.tokens[quoteAt + quote.length - 1].end,
        mention.quote,
        quote
      );

      return page.blocks
        .filter(b => b.start < end && b.end > start)
        .map(b => {
          const partStart = Math.max(start, b.start);
          const partEnd = Math.min(end, b.end);
          return {
            block: b.index,
            start: partStart,
            end: partEnd,
            quote: page.text.slice(partStart, partEnd)
          };
        });
    });
}

export const createTranscriptionResponseBodies = (
  annotationId: string,
  blocks: TranscribedBlock[],
  entities: TranscriptionResponseEntity[] = []
): TranscriptionResponseBody[] => {
  const page = pageTextFromBlocks(blocks);

  return [{
    id: uuidv4(),
    annotation: annotationId,
    purpose: 'transcribing',
    value: blocks
  } as TranscriptionAnnotationBody,
  ...entities.map(entity => {
    const references = (entity.mentions ?? [])
      .flatMap(mention => anchorMention(page, mention));

    const uniqueReferences = [...new Map(
      references.map(reference => [`${reference.block}:${reference.start}:${reference.end}`, reference])
    ).values()];

    return {
      id: uuidv4(),
      annotation: annotationId,
      type: 'Dataset',
      purpose: 'classifying',
      source: entity.class,
      properties: entity.properties,
      references: uniqueReferences
    } as EntityTagAnnotationBody;
  })];
}
