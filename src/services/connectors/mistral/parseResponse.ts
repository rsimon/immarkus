import { v4 as uuidv4 } from 'uuid';
import { AnnotationBody, ImageAnnotation, RectangleGeometry, ShapeType } from '@annotorious/react';
import { AnnotationServiceCrosswalkResponse, EntityReference, EntityTagAnnotationBody, PageTransform, Region, TranscribedBlock, TranscriptionAnnotationBody } from '@/services/Types';
import { parseSimpleOpenAICompatibleTranscriptionResponse as parseOpenAI } from '@/services/utils';
import { parseMention } from '@/services/utils/transcribeOCR';
import { anchorMention, pageTextFromBlocks } from '@/services/utils/ocr';

interface MistralOCRBlock {

  topLeftX: number;
  
  topLeftY: number;
  
  bottomRightX: number;
  
  bottomRightY: number;
  
  content: string;
  
  type: string;

}

const toAnnotation = (blocks: MistralOCRBlock[], transform: PageTransform, entities: any[]): ImageAnnotation => {
  const id = uuidv4();

  const transcription = blocks.map(b => b.content).join('\n\n');

  const transformed = blocks.map(block => ({
    block,
    bbox: transform({
      x: block.topLeftX,
      y: block.topLeftY,
      w: block.bottomRightX - block.topLeftX,
      h: block.bottomRightY - block.topLeftY
    })
  }));

  const minX = Math.min(...transformed.map(({ bbox }) => bbox.x));
  const minY = Math.min(...transformed.map(({ bbox }) => bbox.y));
  const maxX = Math.max(...transformed.map(({ bbox }) => bbox.x + bbox.w));
  const maxY = Math.max(...transformed.map(({ bbox }) => bbox.y + bbox.h));

  return {
    id,
    bodies: [{
      annotation: id,
      purpose: 'transcribing',
      value: transformed.map(({ block, bbox }) => ({
        content: block.content,
        type: block.type,
        bbox
      }))
    }, ...entities.map(e => ({
      id: uuidv4(),
      annotation: id,
      type: 'Dataset',
      purpose: 'classifying',
      source: e.class,
      properties: e.properties,
      references: e.mentions.map(m => parseMention(m, transcription)).filter(Boolean)
    }))] as AnnotationBody[],
    target: {
      annotation: id,
      selector: {
        type: ShapeType.RECTANGLE,
        geometry: {
          bounds: {
            minX,
            minY,
            maxX,
            maxY
          },
          x: minX,
          y: minY,
          w: maxX - maxY,
          h: maxY - minY
        } as RectangleGeometry
      }
    }
  }
}

const uniqueReferences = (references: EntityReference[]): EntityReference[] =>
  [...new Map(references.map(r => [`${r.block}:${r.start}:${r.end}`, r])).values()];

export const parseMistralOCRResponse = (
  data: any,
  _: PageTransform,
  region: Region
): AnnotationServiceCrosswalkResponse => {
  try {
    const ocrPage = data?.pages?.[0];

    if (!ocrPage?.blocks?.length)
      throw new Error('Could not parse response: no text blocks');

    // OCR boxes are in pixels of the image we sent, which covers the selected region
    const scaleX = region.w / ocrPage.dimensions.width;
    const scaleY = region.h / ocrPage.dimensions.height;

    const blocks: TranscribedBlock[] = ocrPage.blocks.filter(b => b.type !== 'image').map((b: any) => ({
      content: b.content ?? '',
      type: b.type,
      bbox: {
        x: region.x + b.topLeftX * scaleX,
        y: region.y + b.topLeftY * scaleY,
        w: (b.bottomRightX - b.topLeftX) * scaleX,
        h: (b.bottomRightY - b.topLeftY) * scaleY
      }
    }));

    const page = pageTextFromBlocks(blocks);

    // Only present if entity classes were requested
    const { entities = [] } = data.documentAnnotation ? JSON.parse(data.documentAnnotation) : {};

    const id = uuidv4();

    const bodies: AnnotationBody[] = [{
      id: uuidv4(),
      annotation: id,
      purpose: 'transcribing',
      value: blocks
    } as TranscriptionAnnotationBody,
    ...entities.map((entity: any) => ({
      id: uuidv4(),
      annotation: id,
      type: 'Dataset',
      purpose: 'classifying',
      source: entity.class,
      properties: entity.properties,
      references: uniqueReferences(
        (entity.mentions ?? [])
          .flatMap((mention: any) => anchorMention(page, mention))
          .flatMap((anchor: any) => anchor.parts)
      )
    } as EntityTagAnnotationBody))];

    const annotations = [{
      id,
      bodies,
      target: {
        annotation: id,
        selector: {
          type: ShapeType.RECTANGLE,
          geometry: {
            bounds: {
              minX: region.x,
              minY: region.y,
              maxX: region.x + region.w,
              maxY: region.y + region.h
            },
            ...region
          }
        }
      }
    }];

    return { annotations };
  } catch (error) {
    console.error(data);
    console.error(error);
    throw error;
  }
}


export const parseResponse = (
  data: any,
  transform: PageTransform,
  region: Region
): AnnotationServiceCrosswalkResponse => {
  if ('pages' in data) {
    return parseMistralOCRResponse(data, transform, region);
  } else {
    // LLM response
    return parseOpenAI(data, transform, region);
  }
}