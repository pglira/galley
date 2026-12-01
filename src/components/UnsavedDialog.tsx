import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

interface Props {
  open: boolean;
  // The name of the snapshot with the changes.
  snapshot: string;
  onSave: () => void;
  onDiscard: () => void;
  onCancel: () => void;
}

// Asks what to do with the unsaved changes of write mode before an action
// that leaves them.
export function UnsavedDialog({ open, snapshot, onSave, onDiscard, onCancel }: Props) {
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onCancel()}>
      <DialogContent showCloseButton={false}>
        <DialogHeader>
          <DialogTitle>Save the changes?</DialogTitle>
          <DialogDescription>
            document.md of snapshot {snapshot} has changes that are not saved.
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button variant="outline" onClick={onCancel}>
            Cancel
          </Button>
          <Button variant="destructive" onClick={onDiscard}>
            Discard
          </Button>
          <Button onClick={onSave}>Save</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
