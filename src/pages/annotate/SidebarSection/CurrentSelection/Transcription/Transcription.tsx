import { Fragment, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ScanText, TextAlignStart } from 'lucide-react';
import { v4 as uuidv4 } from 'uuid';
import { useAnnotator } from '@annotorious/react-manifold';
import { EntityType } from '@/model';
import { TranscriptionAnnotationBody } from '@/services';
import { TooltipProvider } from '@/ui/Tooltip';
import { cn } from '@/ui/utils';
import { splitLines, splitLineSegments, type Highlight, type Segment } from './transcriptionUtils';
import { HighlightedSegment } from './HighlightedSegment';
import { 
  createBody,
  ImageAnnotation, 
  Origin, 
  RectangleGeometry, 
  ShapeType, 
  type User, 
  type W3CAnnotationBody 
} from '@annotorious/react';

interface TranscriptionProps {

  annotatorId: string;

  creator?: User; 

  transcription: TranscriptionAnnotationBody;

  entities: { body: W3CAnnotationBody; entityType: EntityType }[];

}

export const Transcription = (props: TranscriptionProps) => {
  const { creator, entities } = props;

  const { t } = useTranslation('annotate');

  const anno = useAnnotator(props.annotatorId);

  const [hoveredLine, setHoveredLine] = useState<number | null>(null);

  const transcription = useMemo(() => {
    return (props.transcription.value ?? []).map(b => b.content).join('\n');
  }, [props.transcription.value]);

  const lineToBlock = useMemo(() => {
    return (props.transcription.value ?? []).flatMap((block, blockIndex) =>
      block.content.split('\n').map(() => blockIndex)
    );
  }, [props.transcription.value]);

  useEffect(() => {
    if (hoveredLine === null) return;

    const block = props.transcription.value?.[lineToBlock[hoveredLine]];
    if (!block?.bbox) return;

    const { x, y, w, h } = block.bbox;
    const id = uuidv4();

    const highlight: ImageAnnotation = {
      id,
      bodies: [createBody(id, { purpose: 'highlighting' })],
      target: {
        annotation: id,
        selector: {
          type: ShapeType.RECTANGLE,
          geometry: {
            bounds: {
              minX: x,
              minY: y,
              maxX: x + w,
              maxY: y + h,
            },
            x, y, w, h
          } as RectangleGeometry
        }
      }
    };

    anno.state.store.addAnnotation(highlight, Origin.REMOTE);

    return () => {
      anno.state.store.deleteAnnotation(highlight, Origin.REMOTE);
    }
  }, [hoveredLine, lineToBlock, props.transcription.value, anno]);

  useEffect(() => {
    setHoveredLine(null);
  }, [props.annotatorId, props.transcription]);

  const hasGenerator = creator?.name && 'type' in creator;

  const highlights = useMemo<Highlight[]>(() => entities.flatMap(({ body, entityType }) => {
    if (!('references' in body) || !Array.isArray(body.references))
      return [];

    return body.references.map(ref => ({ ...ref, body, entityType }));
  }).sort((a, b) => a.start - b.start), [entities]);

  const lines = useMemo(() => splitLines(transcription), [transcription]);

  const renderLine = (line: Segment, lineIndex: number) => {
    const verticalPadding = cn(
      lineIndex === 0 && 'pt-1.5',
      lineIndex === lines.length - 1 && 'pb-1'
    );

    const hoverProps = {
      onMouseEnter: () => setHoveredLine(lineIndex),
      onMouseLeave: () => setHoveredLine(current => current === lineIndex ? null : current)
    };

    return (
      <Fragment key={lineIndex}>
        <span className={cn(
          'flex self-stretch items-start justify-center bg-muted/60 border-r border-border/70 pl-0.75 pt-0.5 pr-1 select-none text-[11px] text-right text-muted-foreground/70 tabular-nums',
          verticalPadding
        )}>
          {lineIndex + 1}
        </span>

        <span 
          {...hoverProps}
          className={cn('self-start min-w-0 pl-3 font-serif ', verticalPadding)}>
          {splitLineSegments(line, highlights).map(({ start, end, highlight }) => {
            const text = transcription.slice(start, end);
            return highlight
              ? <HighlightedSegment key={start} highlight={highlight}>{text}</HighlightedSegment>
              : text;
          })}
        </span>
      </Fragment>
    )
  }

  return (
    <div className="mb-6">
      {hasGenerator && (
        <div className="text-[11px] flex gap-1 items-center justify-end mb-2.5 mr-0.5 text-muted-foreground/80">
          {creator.name} <ScanText className="size-3.5 mb-px" /> 
        </div>
      )}

      <TooltipProvider delayDuration={200}>
        <div className="border rounded">
          <div className="flex gap-1 items-center p-1 uppercase font-medium text-muted-foreground tracking-wide text-[10px]">
            <TextAlignStart className="size-3 mb-px" strokeWidth={2.5}/> {t('currentSelection.transcription')}
          </div>

          <div className="grid grid-cols-[auto_minmax(0,1fr)] items-start whitespace-pre-wrap tracking-wide rounded-b leading-relaxed border-t max-h-120 overflow-y-auto">
            {lines.map(renderLine)}
          </div>
        </div>
      </TooltipProvider>
    </div>
  )

}