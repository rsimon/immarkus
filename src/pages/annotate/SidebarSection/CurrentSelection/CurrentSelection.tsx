import { Trash2 } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ImageAnnotation, createBody } from '@annotorious/react';
import { useAnnotoriousManifold, useSelection } from '@annotorious/react-manifold';
import { isW3CRelationLinkAnnotation } from '@annotorious/plugin-wires-react';
import { EntityType } from '@/model';
import { Button } from '@/ui/Button';
import { ConfirmedDelete } from '@/components/ConfirmedDelete';
import { EntityTypeBrowserDialog } from '@/components/EntityTypeBrowser';
import { PropertiesForm } from './PropertiesForm';
import { useStore } from '@/store';
import { MultiSelectionTools } from './MultiSelectionTools';

interface SearchDialogState {

  open: boolean;

  annotationId?: string;

}

export const CurrentSelection = () => {

  const { t } = useTranslation('annotate');

  const store = useStore();

  const anno = useAnnotoriousManifold();

  const selection = useSelection<ImageAnnotation>();

  const isCrossImageSelection = useMemo(() => {
    const annotatorIds = new Set(selection.selected.map(s => s.annotatorId));
    return annotatorIds.size > 1;
  }, [selection]);

  const selected: ImageAnnotation[] = 
    selection.selected?.length > 0 ? selection.selected.map(s => s.annotation) : [];

  // Returns true if there is a single, empty annotation selected
  const isEmptyAnnotationSelected = useMemo(() =>
    selection.selected?.length === 1 && (
      !selection.selected[0].annotation.bodies || 
       selection.selected[0].annotation.bodies.length === 0
    )
  , [selection]);

  const ref = useRef<HTMLButtonElement>(null);

  const [searchDialogState, setSearchDialogState] = useState<SearchDialogState>({ open: false });

  const [showAsEmpty, setShowAsEmpty] = useState(isEmptyAnnotationSelected);

  useEffect(() => {
    if (selected.length === 1) { 
      ref.current?.focus();

      const sel = selected[0]

      const hasRelations = store.hasRelatedAnnotations(sel.id);
      const hasBodies = sel.bodies && sel.bodies.length > 0;

      store.findAnnotation(sel.id).then(result => {
        if (result) {
          const [_, source] = result;

          const id = 'uri' in source ? `iiif:${source.manifestId}:${source.id}` : source.id;
          store.getAnnotations(id).then(all => {
            const links = all.filter(a => isW3CRelationLinkAnnotation(a));
            const hasLinks = links.find(link => link.body === sel.id || link.target === sel.id);
            setShowAsEmpty(!(hasRelations || hasBodies || hasLinks));
          });
        }
      });
    } else {
      setShowAsEmpty(true);
    }
  }, [selected.map(s => s.id).join('-'), isEmptyAnnotationSelected, store]);

  const onDelete = (annotation: ImageAnnotation) => 
    anno.deleteAnnotation(annotation.id);

  const onBulkDelete = (annotations: ImageAnnotation[]) =>
    anno.bulkDeleteAnnotations(annotations);

  const onKeyDown = (evt: React.KeyboardEvent) => {
    if (!searchDialogState.open) return;

    const isMetaKey = evt.ctrlKey || evt.metaKey;
    if (isMetaKey) return;

    const ignore = ['Alt', 'Control', 'Meta', 'Shift', 'Tab'];
    if (ignore.includes(evt.key)) return;

    setSearchDialogState({ open: true });
  }

  const onAddEntityType = (entity: EntityType) => {
    const { annotationId } = searchDialogState;

    const annotations = annotationId 
      ? [selected.find(s => s.id === annotationId)].filter(Boolean)
      : selected;

    if (annotations.length === 0) {
      // Should never happen
      console.warn('Attempt to add tag but no annotations selected')
    } else {
      const updated: ImageAnnotation[] = annotations.map(a => { 
        const body = createBody(a, {
            type: 'Dataset',
            purpose: 'classifying',
            source: entity.id
          }, new Date());

        return {
          ...a,
          bodies: [...a.bodies, body]
        }
      });
    
      anno.bulkUpdateAnnotations(updated);
    }

    setSearchDialogState({ open: false });
  }

  return (
    <>
      {selected.length === 0 ? (
        <div className="flex h-full rounded text-sm justify-center items-center w-full text-muted-foreground">
          {t('currentSelection.noAnnotationSelected')}
        </div> 
      ) : selected.length === 1 ? (
        <div 
          key={selected[0].id}
          className="flex flex-col grow h-full max-w-full">
          {showAsEmpty ? (
            <div className="flex grow justify-center items-center">
              <div>
                <Button
                  ref={ref}
                  onClick={() => setSearchDialogState({ open: true })}
                  onKeyDown={onKeyDown}
                  className="px-3 mr-2 focus:outline-hidden focus:ring-2 focus:ring-ring focus:ring-offset-2">{t('currentSelection.addTag')}</Button>

                <Button
                  onClick={() => setShowAsEmpty(false)}
                  variant="outline">{t('currentSelection.addNote')}</Button>
              </div>
            </div>
          ) : (
            <PropertiesForm 
              annotation={selected[0]} 
              annotatorId={selection.selected[0].annotatorId}
              onAddTag={() => setSearchDialogState({ open: true })} />
          )}

          <footer>
            <ConfirmedDelete
              variant="destructive" 
              className="w-full mt-2 mb-2"
              title={t('currentSelection.deleteAnnotation')}
              message={t('currentSelection.confirmDeleteAnnotation')}
              onConfirm={() => onDelete(selected[0])}>
              <Trash2 className="w-4 h-4 mr-2" /> {t('currentSelection.deleteAnnotation')}
            </ConfirmedDelete>
          </footer>
        </div>
      ) : (
        <MultiSelectionTools 
          isCrossImageSelection={isCrossImageSelection}
          selected={selected}
          onAddTag={annotationId => setSearchDialogState({ open: true, annotationId })} 
          onDeleteSelected={() => onBulkDelete(selected)} />
      )}

      <EntityTypeBrowserDialog 
        open={searchDialogState.open} 
        onAddEntityType={onAddEntityType}
        onCancel={() => setSearchDialogState({ open: false })} />
    </>
  )

}