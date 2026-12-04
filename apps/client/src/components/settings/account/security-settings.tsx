import { useState, type FormEvent } from "react";
import { useMutation } from "@tanstack/react-query";
import { toast } from "sonner";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { LockIcon } from "@phosphor-icons/react";
import { changePassword } from "@/actions/auth";
import { extractErrorMessage } from "@/actions/api";

export function SecuritySettings() {
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");

  const mismatch = confirm.length > 0 && next !== confirm;
  const tooShort = next.length > 0 && next.length < 8;

  const mutation = useMutation({
    mutationFn: () => changePassword(current, next),
    onSuccess: () => {
      toast.success("Password updated");
      setCurrent("");
      setNext("");
      setConfirm("");
    },
    onError: (e) => toast.error(extractErrorMessage(e)),
  });

  const canSubmit = current && next && !mismatch && !tooShort && !mutation.isPending;

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (canSubmit) mutation.mutate();
  };

  return (
    <form onSubmit={onSubmit} className="p-6 border rounded-xl shadow-island bg-card">
      <div className="flex items-center gap-3 mb-6">
        <LockIcon className="size-5" />
        <h3 className="text-lg font-semibold">Security</h3>
      </div>
      <div className="space-y-6">
        <div>
          <Label htmlFor="current-password" className="mb-2 block">Current Password</Label>
          <Input
            id="current-password"
            type="password"
            autoComplete="current-password"
            placeholder="Enter current password"
            value={current}
            onChange={(e) => setCurrent(e.target.value)}
          />
        </div>
        <div>
          <Label htmlFor="new-password" className="mb-2 block">New Password</Label>
          <Input
            id="new-password"
            type="password"
            autoComplete="new-password"
            placeholder="At least 8 characters"
            value={next}
            onChange={(e) => setNext(e.target.value)}
            aria-invalid={tooShort}
          />
          {tooShort && <p className="mt-1 text-sm text-destructive">Use at least 8 characters.</p>}
        </div>
        <div>
          <Label htmlFor="confirm-password" className="mb-2 block">Confirm Password</Label>
          <Input
            id="confirm-password"
            type="password"
            autoComplete="new-password"
            placeholder="Confirm new password"
            value={confirm}
            onChange={(e) => setConfirm(e.target.value)}
            aria-invalid={mismatch}
          />
          {mismatch && <p className="mt-1 text-sm text-destructive">Passwords don't match.</p>}
        </div>
        <div className="flex justify-end pt-4">
          <Button type="submit" disabled={!canSubmit}>
            {mutation.isPending ? "Updating…" : "Update Password"}
          </Button>
        </div>
      </div>
    </form>
  );
}
