import { useTranslation } from 'react-i18next';
import { Grid2X2, Grid3X3, Square, X } from 'lucide-react';
import { LoadedImage } from '@/model';
import { Button } from '@/ui/Button';
import { DialogHeader, DialogTitle } from '@/ui/Dialog';
import { Separator } from '@/ui/Separator';
import { Skeleton } from '@/ui/Skeleton';
import { ToggleGroup, ToggleGroupItem } from '@/ui/ToggleGroup';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/ui/Tooltip';
import { VisuallyHidden } from '@radix-ui/react-visually-hidden';
import { DialogDescription } from '@radix-ui/react-dialog';
import { Label } from '@/ui/Label';
import { cn } from '@/ui/utils';
import { IconSize, ResolvedSearchResult, SearchScope } from '../Types';

interface ToolbarProps {
  
  disabled: boolean;

  queryImage?: Blob;

  imagesInWorkspace: LoadedImage[];

  searchScope: SearchScope;

  iconSize: IconSize;

  results?: ResolvedSearchResult[];

  onChangeSearchScope(scope: SearchScope): void;

  onChangeIconSize(size: IconSize): void;

  onClose(): void;

}

export const Toolbar = (props: ToolbarProps) => {
  const { t } = useTranslation('smartTools');

  return (
    <DialogHeader className="flex flex-row justify-between border-b bg-white">
      <DialogTitle className="m-0 p-2">
        <div className="flex items-center gap-2">
          {props.queryImage ? (
            <img
              className="size-12 rounded-sm object-cover"
              src={URL.createObjectURL(props.queryImage)} />
          ) : (
            <Skeleton className="size-12 rounded-sm" />
          )}
          
          <div className="p-0.5 text-xs font-normal text-muted-foreground">
            {props.results ? (
              <span>{t('visualSearch.toolbar.showingMatches', { count: props.results.length })}</span>
            ) : (
              <span>{t('visualSearch.toolbar.searching')}</span>
            )}
          </div>
        </div>
      </DialogTitle>

      <VisuallyHidden>
        <DialogDescription>
          {t('visualSearch.toolbar.dialogDescription')}
        </DialogDescription>
      </VisuallyHidden>

      <div className="flex gap-2.5 items-center mb-0">
        <Label className={cn(
          'text-xs font-normal',
          props.disabled && 'opacity-50'
        )}>
          {t('visualSearch.toolbar.searchInside')}
        </Label>

        <ToggleGroup
          type="single"
          variant="outline"
          className="shadow-none! mb-0"
          value={props.searchScope}
          onValueChange={value => {
            if (value) props.onChangeSearchScope(value as SearchScope)
          }}>
          <ToggleGroupItem 
            value="this"
            className="text-xs font-normal data-[state=on]:bg-primary data-[state=on]:text-white data-[state=on]:border-primary">
            {t('visualSearch.toolbar.sourceImage')}
          </ToggleGroupItem>

          <ToggleGroupItem
            disabled={props.imagesInWorkspace.length < 2}
            value="workspace"
            className="text-xs font-normal data-[state=on]:bg-primary data-[state=on]:text-white data-[state=on]:border-primary">
            {t('visualSearch.toolbar.currentlyOpenImages')}
          </ToggleGroupItem>

          <ToggleGroupItem
            value="all"
            className="text-xs font-normal data-[state=on]:bg-primary data-[state=on]:text-white data-[state=on]:border-primary">
            {t('visualSearch.toolbar.allImages')}
          </ToggleGroupItem>
        </ToggleGroup>
      </div>

      <div className="flex gap-1 items-center pr-2">
        <ToggleGroup 
          disabled={props.disabled}
          type="single"
          className="gap-1"
          value={props.iconSize}
          onValueChange={value => {
            if (value) props.onChangeIconSize(value as IconSize)
          }}>
          <Tooltip>
            <TooltipTrigger asChild>
              <div>
                <ToggleGroupItem 
                  value="sm" 
                  size="sm"
                  className="data-[state=on]:bg-primary data-[state=on]:text-white">
                  <Grid3X3 className="size-4" />
                </ToggleGroupItem>
              </div>
            </TooltipTrigger>
            <TooltipContent>{t('visualSearch.toolbar.smallThumbnails')}</TooltipContent>
          </Tooltip>

          <Tooltip>
            <TooltipTrigger asChild>
              <div>
                <ToggleGroupItem 
                  value="md" 
                  size="sm"
                  className="data-[state=on]:bg-primary data-[state=on]:text-white">
                  <Grid2X2 className="size-4" />
                </ToggleGroupItem>
              </div>
            </TooltipTrigger>
            <TooltipContent>{t('visualSearch.toolbar.mediumThumbnails')}</TooltipContent>
          </Tooltip>

          <Tooltip>
            <TooltipTrigger asChild>
              <div>
                <ToggleGroupItem 
                  value="lg" 
                  size="sm"
                  className="data-[state=on]:bg-primary data-[state=on]:text-white">
                  <Square className="size-4" />
                </ToggleGroupItem>
              </div>
            </TooltipTrigger>
            <TooltipContent>{t('visualSearch.toolbar.largeThumbnails')}</TooltipContent>
          </Tooltip>
        </ToggleGroup>

        <Separator orientation="vertical" className="h-4" />

        <Button
          variant="ghost"
          size="icon"
          onClick={props.onClose}>
          <X className="size-4" />
        </Button>
      </div>
    </DialogHeader>
  )

}