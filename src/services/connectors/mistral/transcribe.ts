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

const MOCK_OCR_RESPONSE = {
  "pages": [
    {
      "index": 0,
      "markdown": "Exeter, N.H. March 4. 1860\n\nDear Wife:\n\nWhen I wrote you before I was just starting\n\non a little speech making tow, taking the boys with me—\n\nOn Thursday they went with me to Concord, where I spoke in\n\nday light, and back to Manchester where I spoke at my\n\nFriday we came down to Lawrence the place of the Penn\n\nbenton Mile tragedy— where we remained four hours\n\nawaiting the train back to Exeter— When it came, we went\n\nupon it to Exeter where the boys got off, and I went on to\n\nDover and spoke then Friday evening— Saturday I came\n\nback to Exeter, reaching here about noon, and finding the\n\nboys all right, having caught up with their lessons—\n\nBob had a letter from you saying Willie and Dewey were\n\nvery sick the Saturday night after I left. Having no despatch\n\nfrom you, and having one from Springfield, of Wednesday, from\n\nMr. Fitzhugh, saying nothing about our family, I trust the dear\n\nlittle fellows are well again—\n\nThis is Sunday morning, and according to Bob's own, I am\n\nto go to Church once today— Tomorrow I have farewrecked to\n\nthe boys, go to Hartford, Conn. and speak there in the evening;\n\nTuesday at Menden, and Wednesday at New Haven— and\n\nThursday at Woonsocket R.I.— Then I start home, and\n\nthink I will not stop— I may be delayed in New York\n\nCity an hour or two— I have been unable to escape this too—\n\nIf I had foreseen it I think I would not have come East at all.\n\nThe speech at New York, being within my calculation before\n\nI started, went off partially well, and gave me no trouble whatever.\n\n43401",
      "images": [],
      "tables": [],
      "hyperlinks": [],
      "header": null,
      "footer": null,
      "dimensions": {
        "dpi": 200,
        "height": 1964,
        "width": 1547
      },
      "blocks": [
        {
          "topLeftX": 681,
          "topLeftY": 83,
          "bottomRightX": 1332,
          "bottomRightY": 153,
          "content": "Exeter, N.H. March 4. 1860",
          "confidenceScores": null,
          "type": "header"
        },
        {
          "topLeftX": 189,
          "topLeftY": 147,
          "bottomRightX": 465,
          "bottomRightY": 238,
          "content": "Dear Wife:",
          "confidenceScores": null,
          "type": "text"
        },
        {
          "topLeftX": 438,
          "topLeftY": 226,
          "bottomRightX": 1477,
          "bottomRightY": 301,
          "content": "When I wrote you before I was just starting",
          "confidenceScores": null,
          "type": "text"
        },
        {
          "topLeftX": 37,
          "topLeftY": 295,
          "bottomRightX": 1431,
          "bottomRightY": 366,
          "content": "on a little speech making tow, taking the boys with me—",
          "confidenceScores": null,
          "type": "text"
        },
        {
          "topLeftX": 51,
          "topLeftY": 354,
          "bottomRightX": 1459,
          "bottomRightY": 421,
          "content": "On Thursday they went with me to Concord, where I spoke in",
          "confidenceScores": null,
          "type": "text"
        },
        {
          "topLeftX": 48,
          "topLeftY": 415,
          "bottomRightX": 1470,
          "bottomRightY": 493,
          "content": "day light, and back to Manchester where I spoke at my",
          "confidenceScores": null,
          "type": "text"
        },
        {
          "topLeftX": 43,
          "topLeftY": 482,
          "bottomRightX": 1459,
          "bottomRightY": 550,
          "content": "Friday we came down to Lawrence the place of the Penn",
          "confidenceScores": null,
          "type": "text"
        },
        {
          "topLeftX": 37,
          "topLeftY": 541,
          "bottomRightX": 1488,
          "bottomRightY": 617,
          "content": "benton Mile tragedy— where we remained four hours",
          "confidenceScores": null,
          "type": "text"
        },
        {
          "topLeftX": 43,
          "topLeftY": 606,
          "bottomRightX": 1482,
          "bottomRightY": 682,
          "content": "awaiting the train back to Exeter— When it came, we went",
          "confidenceScores": null,
          "type": "text"
        },
        {
          "topLeftX": 34,
          "topLeftY": 676,
          "bottomRightX": 1474,
          "bottomRightY": 755,
          "content": "upon it to Exeter where the boys got off, and I went on to",
          "confidenceScores": null,
          "type": "text"
        },
        {
          "topLeftX": 37,
          "topLeftY": 743,
          "bottomRightX": 1466,
          "bottomRightY": 814,
          "content": "Dover and spoke then Friday evening— Saturday I came",
          "confidenceScores": null,
          "type": "text"
        },
        {
          "topLeftX": 43,
          "topLeftY": 806,
          "bottomRightX": 1449,
          "bottomRightY": 883,
          "content": "back to Exeter, reaching here about noon, and finding the",
          "confidenceScores": null,
          "type": "text"
        },
        {
          "topLeftX": 46,
          "topLeftY": 873,
          "bottomRightX": 1378,
          "bottomRightY": 950,
          "content": "boys all right, having caught up with their lessons—",
          "confidenceScores": null,
          "type": "text"
        },
        {
          "topLeftX": 51,
          "topLeftY": 934,
          "bottomRightX": 1474,
          "bottomRightY": 1016,
          "content": "Bob had a letter from you saying Willie and Dewey were",
          "confidenceScores": null,
          "type": "text"
        },
        {
          "topLeftX": 51,
          "topLeftY": 1005,
          "bottomRightX": 1508,
          "bottomRightY": 1075,
          "content": "very sick the Saturday night after I left. Having no despatch",
          "confidenceScores": null,
          "type": "text"
        },
        {
          "topLeftX": 43,
          "topLeftY": 1068,
          "bottomRightX": 1505,
          "bottomRightY": 1144,
          "content": "from you, and having one from Springfield, of Wednesday, from",
          "confidenceScores": null,
          "type": "text"
        },
        {
          "topLeftX": 46,
          "topLeftY": 1130,
          "bottomRightX": 1496,
          "bottomRightY": 1211,
          "content": "Mr. Fitzhugh, saying nothing about our family, I trust the dear",
          "confidenceScores": null,
          "type": "text"
        },
        {
          "topLeftX": 43,
          "topLeftY": 1203,
          "bottomRightX": 819,
          "bottomRightY": 1272,
          "content": "little fellows are well again—",
          "confidenceScores": null,
          "type": "text"
        },
        {
          "topLeftX": 46,
          "topLeftY": 1260,
          "bottomRightX": 1482,
          "bottomRightY": 1333,
          "content": "This is Sunday morning, and according to Bob's own, I am",
          "confidenceScores": null,
          "type": "text"
        },
        {
          "topLeftX": 51,
          "topLeftY": 1325,
          "bottomRightX": 1466,
          "bottomRightY": 1404,
          "content": "to go to Church once today— Tomorrow I have farewrecked to",
          "confidenceScores": null,
          "type": "text"
        },
        {
          "topLeftX": 37,
          "topLeftY": 1396,
          "bottomRightX": 1496,
          "bottomRightY": 1469,
          "content": "the boys, go to Hartford, Conn. and speak there in the evening;",
          "confidenceScores": null,
          "type": "text"
        },
        {
          "topLeftX": 37,
          "topLeftY": 1461,
          "bottomRightX": 1474,
          "bottomRightY": 1528,
          "content": "Tuesday at Menden, and Wednesday at New Haven— and",
          "confidenceScores": null,
          "type": "text"
        },
        {
          "topLeftX": 46,
          "topLeftY": 1520,
          "bottomRightX": 1449,
          "bottomRightY": 1589,
          "content": "Thursday at Woonsocket R.I.— Then I start home, and",
          "confidenceScores": null,
          "type": "text"
        },
        {
          "topLeftX": 46,
          "topLeftY": 1592,
          "bottomRightX": 1449,
          "bottomRightY": 1659,
          "content": "think I will not stop— I may be delayed in New York",
          "confidenceScores": null,
          "type": "text"
        },
        {
          "topLeftX": 37,
          "topLeftY": 1649,
          "bottomRightX": 1496,
          "bottomRightY": 1718,
          "content": "City an hour or two— I have been unable to escape this too—",
          "confidenceScores": null,
          "type": "text"
        },
        {
          "topLeftX": 37,
          "topLeftY": 1710,
          "bottomRightX": 1496,
          "bottomRightY": 1789,
          "content": "If I had foreseen it I think I would not have come East at all.",
          "confidenceScores": null,
          "type": "text"
        },
        {
          "topLeftX": 51,
          "topLeftY": 1781,
          "bottomRightX": 1466,
          "bottomRightY": 1854,
          "content": "The speech at New York, being within my calculation before",
          "confidenceScores": null,
          "type": "text"
        },
        {
          "topLeftX": 37,
          "topLeftY": 1848,
          "bottomRightX": 1508,
          "bottomRightY": 1919,
          "content": "I started, went off partially well, and gave me no trouble whatever.",
          "confidenceScores": null,
          "type": "text"
        },
        {
          "topLeftX": 0,
          "topLeftY": 1895,
          "bottomRightX": 93,
          "bottomRightY": 1927,
          "content": "43401",
          "confidenceScores": null,
          "type": "footer"
        }
      ]
    }
  ],
  "model": "mistral-ocr-4-1",
  "documentAnnotation": "{\"entities\": [{\"class\": \"place\", \"properties\": {\"Translated\": \"Exeter, N.H.\"}, \"mentions\": [{\"quote\": \"Exeter, N.H.\", \"context\": \"Exeter, N.H. March 4. 1860\"}, {\"quote\": \"back to Exeter\", \"context\": \"awaiting the train back to Exeter— When it came\"}, {\"quote\": \"to Exeter\", \"context\": \"we went upon it to Exeter where the boys got off\"}, {\"quote\": \"to Exeter\", \"context\": \"Saturday I came back to Exeter, reaching here about noon\"}]}, {\"class\": \"place\", \"properties\": {\"Translated\": \"Concord\"}, \"mentions\": [{\"quote\": \"to Concord\", \"context\": \"they went with me to Concord, where I spoke in\"}]}, {\"class\": \"place\", \"properties\": {\"Translated\": \"Manchester\"}, \"mentions\": [{\"quote\": \"to Manchester\", \"context\": \"and back to Manchester where I spoke at my\"}]}, {\"class\": \"place\", \"properties\": {\"Translated\": \"Lawrence\"}, \"mentions\": [{\"quote\": \"to Lawrence\", \"context\": \"we came down to Lawrence the place of the Penn\"}]}, {\"class\": \"place\", \"properties\": {\"Translated\": \"Dover\"}, \"mentions\": [{\"quote\": \"to Dover\", \"context\": \"and I went on to Dover and spoke then Friday evening\"}]}, {\"class\": \"place\", \"properties\": {\"Translated\": \"Springfield\"}, \"mentions\": [{\"quote\": \"from Springfield\", \"context\": \"having one from Springfield, of Wednesday, from\"}]}, {\"class\": \"place\", \"properties\": {\"Translated\": \"Hartford, Conn.\"}, \"mentions\": [{\"quote\": \"to Hartford, Conn.\", \"context\": \"the boys, go to Hartford, Conn. and speak there in the evening\"}]}, {\"class\": \"place\", \"properties\": {\"Translated\": \"Menden\"}, \"mentions\": [{\"quote\": \"at Menden\", \"context\": \"Tuesday at Menden, and Wednesday at New Haven—\"}]}, {\"class\": \"place\", \"properties\": {\"Translated\": \"New Haven\"}, \"mentions\": [{\"quote\": \"at New Haven\", \"context\": \"Wednesday at New Haven— and Thursday at Woonsocket R.I.\"}]}, {\"class\": \"place\", \"properties\": {\"Translated\": \"Woonsocket R.I.\"}, \"mentions\": [{\"quote\": \"at Woonsocket R.I.\", \"context\": \"Thursday at Woonsocket R.I.— Then I start home\"}]}, {\"class\": \"place\", \"properties\": {\"Translated\": \"New York City\"}, \"mentions\": [{\"quote\": \"in New York\", \"context\": \"I may be delayed in New York City an hour or two\"}]}, {\"class\": \"place\", \"properties\": {\"Translated\": \"New York\"}, \"mentions\": [{\"quote\": \"at New York\", \"context\": \"The speech at New York, being within my calculation\"}]}, {\"class\": \"person\", \"properties\": {\"Translated\": \"Bob\"}, \"mentions\": [{\"quote\": \"Bob had a letter\", \"context\": \"their lessons— Bob had a letter from you saying\"}, {\"quote\": \"Bob's own\", \"context\": \"according to Bob's own, I am to go to Church\"}]}, {\"class\": \"person\", \"properties\": {\"Translated\": \"Willie\"}, \"mentions\": [{\"quote\": \"Willie and Dewey\", \"context\": \"saying Willie and Dewey were very sick the Saturday\"}]}, {\"class\": \"person\", \"properties\": {\"Translated\": \"Dewey\"}, \"mentions\": [{\"quote\": \"Willie and Dewey\", \"context\": \"saying Willie and Dewey were very sick the Saturday\"}]}, {\"class\": \"person\", \"properties\": {\"Translated\": \"Mr. Fitzhugh\"}, \"mentions\": [{\"quote\": \"Mr. Fitzhugh\", \"context\": \"Wednesday, from Mr. Fitzhugh, saying nothing about our family\"}]}, {\"class\": \"person\", \"properties\": {\"Translated\": \"Wife\"}, \"mentions\": [{\"quote\": \"Dear Wife\", \"context\": \"Dear Wife: When I wrote you before\"}]}]}",
  "usageInfo": {
    "pagesProcessed": 1,
    "docSizeBytes": 466950
  }
}