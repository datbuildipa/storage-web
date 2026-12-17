import { useState } from 'react';
import { AlertTriangle } from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { useUploadStore } from '@/stores/upload.store';
import { useTranslation } from '@/hooks/useTranslation';
import { formatBytes } from '@/utils/format';

export function DuplicateConflictDialog() {
  const prompt = useUploadStore((s) => s.activeDuplicatePrompt);
  const { t } = useTranslation();
  const [applyToAll, setApplyToAll] = useState(false);

  if (!prompt) return null;

  const choose = (action: 'skip' | 'replace' | 'rename') => {
    prompt.resolve({ action, applyToAll });
    setApplyToAll(false);
  };

  return (
    <Dialog open={Boolean(prompt)} onOpenChange={(open) => !open && choose('skip')}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <div className="flex items-center gap-2.5 text-amber-500">
            <AlertTriangle className="h-5 w-5 shrink-0" />
            <DialogTitle>{t.upload.duplicateDialogTitle}</DialogTitle>
          </div>
          <DialogDescription className="pt-2 leading-relaxed">
            {t.upload.duplicateDialogDesc
              .replace('{name}', prompt.fileName)
              .replace('{folder}', prompt.folderPath)
              .replace('{repo}', prompt.repository)}
          </DialogDescription>
        </DialogHeader>

        <div className="rounded-lg border border-border bg-muted/40 p-3 text-xs text-muted-foreground">
          <div className="font-medium text-foreground">{prompt.existingFile.originalName}</div>
          <div className="mt-1 flex items-center justify-between">
            <span>{formatBytes(prompt.existingFile.size)}</span>
            <span>Release: {prompt.existingFile.releaseTag}</span>
          </div>
        </div>

        <label className="flex cursor-pointer items-center gap-2 text-sm">
          <input
            type="checkbox"
            className="h-4 w-4 rounded border-input accent-primary"
            checked={applyToAll}
            onChange={(e) => setApplyToAll(e.target.checked)}
          />
          <span>{t.common.applyToAll}</span>
        </label>

        <DialogFooter className="gap-2 sm:justify-between">
          <Button variant="outline" onClick={() => choose('skip')}>
            {t.upload.skip}
          </Button>
          <div className="flex gap-2">
            <Button variant="secondary" onClick={() => choose('rename')}>
              {t.upload.autoRename}
            </Button>
            <Button variant="default" onClick={() => choose('replace')}>
              {t.upload.replace}
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
