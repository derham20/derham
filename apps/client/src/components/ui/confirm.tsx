import {
  Dialog,
  DialogTitle,
  DialogContent,
  DialogFooter,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { useRef, useState } from "react";

const ConfirmDialog = ({
  isOpen,
  title,
  description,
  handleConfirm,
  destructive,
  confirmLabel = "Confirm",
}: {
  isOpen: boolean;
  title: string;
  description: React.ReactNode;
  handleConfirm: (value: boolean) => void;
  destructive?: boolean;
  confirmLabel?: string;
}) => {
  return (
    <Dialog
      open={isOpen}
      onOpenChange={(open) => {
        // Escape or a click outside means "no", never "yes".
        if (!open) {
          handleConfirm(false);
        }
      }}
    >
      <DialogContent className="max-w-md!">
        <DialogTitle>{title}</DialogTitle>
        <div className="text-sm text-muted-foreground">{description}</div>
        <DialogFooter>
          <Button variant="outline" onClick={() => handleConfirm(false)}>
            Cancel
          </Button>
          <Button
            variant={destructive ? "destructive" : "default"}
            onClick={() => handleConfirm(true)}
          >
            {confirmLabel}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

interface ConfirmOverrides {
  title?: string;
  description?: React.ReactNode;
  destructive?: boolean;
  confirmLabel?: string;
}

export const useConfirm = ({
  title,
  description,
  destructive = false,
}: {
  title: string;
  description: string;
  destructive?: boolean;
}) => {
  const [isOpen, setIsOpen] = useState(false);
  // Per-call wording, e.g. a warning that lists what's at stake.
  const [overrides, setOverrides] = useState<ConfirmOverrides>({});

  const promiseRef = useRef<
    ((value: boolean | PromiseLike<boolean>) => void) | null
  >(null);

  const confirm = (next: ConfirmOverrides = {}) => {
    setOverrides(next);
    setIsOpen(true);
    return new Promise((resolve) => {
      promiseRef.current = resolve;
    });
  };

  const handleConfirm = (value: boolean) => {
    setIsOpen(false);
    if (promiseRef.current) {
      promiseRef.current(value);
    } else {
      console.warn("No promise found");
    }
  };

  return {
    confirmDialog: (
      <ConfirmDialog
        isOpen={isOpen}
        handleConfirm={handleConfirm}
        title={overrides.title ?? title}
        description={overrides.description ?? description}
        destructive={overrides.destructive ?? destructive}
        confirmLabel={overrides.confirmLabel}
      />
    ),
    confirm,
  };
};
