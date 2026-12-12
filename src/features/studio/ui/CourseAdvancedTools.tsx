'use client';

import type { ReactNode } from 'react';
import { Settings2 } from 'lucide-react';
import { useTranslations } from 'next-intl';

import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle, SheetTrigger } from '@/components/ui/sheet';
import { CanvasButton } from '@/features/canvas/ui';

export function CourseAdvancedTools({ children, open, onOpenChange }: {
  children: ReactNode;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}) {
  const t = useTranslations('studioWorkspace');
  const close = useTranslations('staffUi.studio.courses.readiness');
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetTrigger asChild>
        <CanvasButton variant="outline"><Settings2 aria-hidden="true" />{t('more')}</CanvasButton>
      </SheetTrigger>
      <SheetContent closeLabel={close('close')} className="w-full overflow-y-auto">
        <SheetHeader>
          <SheetTitle className="pr-8">{t('more')}</SheetTitle>
          <SheetDescription className="sr-only">{t('contents')}</SheetDescription>
        </SheetHeader>
        <div className="flex flex-col gap-3 px-5 pb-6">{children}</div>
      </SheetContent>
    </Sheet>
  );
}
