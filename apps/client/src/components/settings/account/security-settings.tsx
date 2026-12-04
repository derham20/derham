import { useRef, useState, type FormEvent } from "react";
import { useMutation } from "@tanstack/react-query";
import { toast } from "sonner";
import { CircleNotchIcon, LockIcon } from "@phosphor-icons/react";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { changePassword } from "@/actions/auth";
import { extractErrorMessage } from "@/actions/api";

type Field = "current" | "next" | "confirm";
type Errors = Partial<Record<Field, string>>;

const MIN_LENGTH = 8;

function validate(values: Record<Field, string>): Errors {
  const errors: Errors = {};
  if (!values.current) errors.current = "Enter your current password.";
  if (values.next.length < MIN_LENGTH) errors.next = `Use at least ${MIN_LENGTH} characters.`;
  if (values.confirm !== values.next) errors.confirm = "The passwords don't match.";
  return errors;
}

export function SecuritySettings() {
  const [values, setValues] = useState<Record<Field, string>>({ current: "", next: "", confirm: "" });
  const [errors, setErrors] = useState<Errors>({});
  const refs = {
    current: useRef<HTMLInputElement>(null),
    next: useRef<HTMLInputElement>(null),
    confirm: useRef<HTMLInputElement>(null),
  };

  const mutation = useMutation({
    mutationFn: () => changePassword(values.current, values.next),
    onSuccess: () => {
      toast.success("Password updated");
      setValues({ current: "", next: "", confirm: "" });
    },
    onError: (err) => {
      const message = extractErrorMessage(err);
      // A wrong current password belongs next to that field, not in a toast.
      if (message.toLowerCase().includes("current password")) {
        setErrors({ current: message });
        refs.current.current?.focus();
      } else {
        toast.error(message);
      }
    },
  });

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    const found = validate(values);
    setErrors(found);
    const first = (["current", "next", "confirm"] as const).find((f) => found[f]);
    if (first) {
      refs[first].current?.focus();
      return;
    }
    mutation.mutate();
  };

  const field = (name: Field, label: string, autoComplete: string, hint?: string) => {
    const id = `password-${name}`;
    const describedBy = errors[name] ? `${id}-error` : hint ? `${id}-hint` : undefined;
    return (
      <div className="flex flex-col gap-1.5">
        <Label htmlFor={id} className="text-foreground/80">
          {label}
        </Label>
        <Input
          ref={refs[name]}
          id={id}
          type="password"
          autoComplete={autoComplete}
          value={values[name]}
          onChange={(e) => {
            setValues((v) => ({ ...v, [name]: e.target.value }));
            if (errors[name]) setErrors((er) => ({ ...er, [name]: undefined }));
          }}
          aria-invalid={!!errors[name]}
          aria-describedby={describedBy}
        />
        {errors[name] ? (
          <p id={`${id}-error`} className="text-xs text-destructive">
            {errors[name]}
          </p>
        ) : (
          hint && (
            <p id={`${id}-hint`} className="text-xs text-muted-foreground">
              {hint}
            </p>
          )
        )}
      </div>
    );
  };

  return (
    <form onSubmit={onSubmit} noValidate className="p-6 border rounded-xl shadow-island bg-card">
      <div className="flex items-center gap-3 mb-6">
        <LockIcon className="size-5" />
        <h3 className="text-lg font-semibold">Password</h3>
      </div>
      <div className="flex flex-col gap-6 max-w-md">
        {field("current", "Current password", "current-password")}
        {field("next", "New password", "new-password", `At least ${MIN_LENGTH} characters.`)}
        {field("confirm", "Confirm new password", "new-password")}
      </div>
      <div className="flex justify-end mt-6">
        <Button type="submit" disabled={mutation.isPending}>
          {mutation.isPending && <CircleNotchIcon className="animate-spin" />}
          Update password
        </Button>
      </div>
    </form>
  );
}
