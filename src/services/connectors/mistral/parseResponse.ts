import { v4 as uuidv4 } from 'uuid';
import { ShapeType } from '@annotorious/react';
import type { AnnotationBody } from '@annotorious/react';
import { AnnotationServiceCrosswalkResponse, PageTransform, Region, TranscribedBlock } from '@/services/Types';
import { parseSimpleOpenAICompatibleTranscriptionResponse as parseOpenAI } from '@/services/utils';
import { createTranscriptionResponseBodies } from '@/services/utils/transcribeOCR';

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

    // Only present if entity classes were requested
    const { entities = [] } = data.documentAnnotation ? JSON.parse(data.documentAnnotation) : {};

    const id = uuidv4();

    const bodies = createTranscriptionResponseBodies(id, blocks, entities) as AnnotationBody[];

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