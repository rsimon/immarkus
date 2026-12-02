import { Mistral } from '@mistralai/mistralai';
import { fileToBase64, getTranscriptionPrompt, urlToBase64 } from '@/services/utils';
import { AnnotationServiceResponse, PageTransform, ServiceRequestArgs } from '@/services/Types';
import { EntityType, PropertyDefinition } from '@/model';

export const getPrompt = (options?: Record<string, any>, tags: EntityType[] = []): string | undefined =>
  options?.model?.includes('ocr') ? undefined : getTranscriptionPrompt(tags);

const compact = <T extends object>(obj: T): T =>
  Object.fromEntries(Object.entries(obj).filter(([, v]) => v !== undefined)) as T;

const propertyToOCRSchema = (property: PropertyDefinition): Record<string, unknown> | undefined => {
  const description = property.description;

  switch (property.type) {
    case 'text':
      return compact(property.multiple
        ? { type: 'array', items: { type: 'string' }, description }
        : { type: ['string', 'null'], description });

    case 'number':
      return compact({ type: ['number', 'null'], description });

    case 'enum':
      return compact(property.multiple
        ? { type: 'array', items: { type: 'string', enum: property.values }, description }
        : { type: ['string', 'null'], enum: [...property.values, null], description });

    default:
      return undefined;
  }
}

const mentionOCRSchema = {
  type: 'object',
  properties: {
    quote: {
      type: 'string',
      description: 'The name or expression that refers to the entity, copied exactly as written. Include only the words that refer to the entity itself, not surrounding words (e.g. "Vienna", not "to Vienna"). If several entities are named together (e.g. "Alice and Bob"), report a separate mention for each, quoting only its own name.'
    },
    context: {
      type: 'string',
      description: 'The text surrounding the quote, copied exactly as written, including the quote itself, plus 2-3 words before and after (for scripts that do not separate words with spaces: about 5-8 characters). Keep line breaks as they appear.'
    }
  },
  required: ['quote', 'context'],
  additionalProperties: false
}

const entityTypeToOCRSchema = (tag: EntityType) => {
  const props = Object.fromEntries(
    (tag.properties || [])
      .map(p => [p.name, propertyToOCRSchema(p)] as const)
      .filter(([, schema]) => schema !== undefined)
  );

  return {
    type: 'object',
    description: [tag.label && tag.label !== tag.id ? `${tag.label}.` : undefined, tag.description]
      .filter(Boolean).join(' ') || undefined,
    properties: {
      class: { const: tag.id },
      properties: {
        type: 'object',
        properties: props,
        required: Object.keys(props),
        additionalProperties: false
      },
      mentions: {
        type: 'array',
        description: 'Every mention of this one entity instance in the text.',
        items: mentionOCRSchema
      }
    },
    required: ['class', 'properties', 'mentions'],
    additionalProperties: false
  };
}

const buildOCRSchema = (tags: EntityType[]) => ({
  type: 'object',
  properties: {
    entities: {
      type: 'array',
      items: tags.length === 1
        ? entityTypeToOCRSchema(tags[0])
        : { anyOf: tags.map(entityTypeToOCRSchema) }
    }
  },
  required: ['entities'],
  additionalProperties: false
});

const buildOCRPrompt = (tags: EntityType[]): string => {
  const classes = tags.map(tag => [
    `### Class: "${tag.id}"`,
    tag.label && tag.label !== tag.id ? `Also known as: ${tag.label}` : undefined,
    tag.description
  ].filter(Boolean).join('\n')).join('\n\n');

  return `The document is a region selected from a larger document by a researcher.
Extract every individual entity that belongs to one of the classes below.
Return each entity under the key matching its class id.

${classes}

## Rules

* List each individual entity as one list item. Do not merge different entity instances into the same item.
* List each entity INSTANCE exactly once. Create different items for different instances (e.g. different persons), but not multiple items for multiple MENTIONS of the same instance.
* Record each mention of an instance in its "mentions" list. Quotes and context must be verbatim: do not modernize, translate, correct or add punctuation. Retain line breaks.
* Include an entity even if you cannot fill a property; use null (or [] for lists).
* If the document contains no legible text, return an empty array for every class.`;
};

export const transcribe = (image: File | string, _t: PageTransform, args: ServiceRequestArgs = {}) => {
  const { options = {}, tags = [], customPrompt } = args;
  const apiKey = options['api-key'];
  const model = options['model'] as string;

  // Should never happen
  if (!apiKey || !model)
    throw new Error('Missing access configuration');

  const generator = {
    id: model,
    name: `Mistral (${model})`,
    homepage: 'https://docs.mistral.ai/api'
  };

  const client = new Mistral({ apiKey });

  const submit = (imageUrl: string) => {
    if (model.includes('ocr')) {
      const annotation = tags.length > 0 ? {
        documentAnnotationFormat: { 
          type: 'json_schema' as const, 
          jsonSchema: { 
            name: 'entities', 
            schemaDefinition: buildOCRSchema(tags), 
            strict: true
          } 
        },
        documentAnnotationPrompt: buildOCRPrompt(tags)
      } : {};

      return client.ocr.process({
        model,
        document: {
          type: 'image_url',
          imageUrl
        },
        includeBlocks: true,
        ...annotation
      }).then((data: any) => ({ generator, data } as AnnotationServiceResponse));
     
      // return Promise.resolve({ generator, data: MOCK_OCR_RESPONSE } as AnnotationServiceResponse);
    } else {
      const prompt = customPrompt ?? getPrompt(options, tags);
      if (!prompt)
        throw new Error('Missing transcription prompt');

      return client.chat.complete({
        model,
        maxTokens: 12000,
        messages: [
          {
            role: 'user',
            content: [{
              type: 'text',
              text: prompt
            },{
              type: 'image_url',
              imageUrl
            }]
          },
        ],
      }).then((data: any) => ({ generator, data } as AnnotationServiceResponse));
    }
  }

  if (typeof image === 'string') {
    return urlToBase64(image).then(base64 =>  
      submit(`data:image/jpeg;base64,${base64}`));
  } else {
    return fileToBase64(image as File).then(base64 => 
      submit(`data:image/jpeg;base64,${base64}`));
  }
}