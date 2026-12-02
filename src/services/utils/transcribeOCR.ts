import { v4 as uuidv4 } from 'uuid';
import type {
  EntityMention,
  EntityTagAnnotationBody,
  TranscribedBlock,
  TranscriptionAnnotationBody,
  TranscriptionResponseBody
} from '../Types';
import { anchorMention, pageTextFromBlocks } from './ocr/anchoring';

interface TranscriptionResponseEntity {

  class: string;
  
  properties: EntityTagAnnotationBody['properties'];
  
  mentions?: EntityMention[];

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
