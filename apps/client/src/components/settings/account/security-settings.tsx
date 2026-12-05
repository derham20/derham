import { useRef, useState, type FormEvent } from "react";
import { useMutation } from "@tanstack/react-query";
import { toast } from "sonner";
import { CircleNotchIcon, LockIcon } from "@phosphor-icons/react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { changePassword } from "@/actions/auth";
import { extractErrorMessage } from "@/actions/api";
import { SettingRow, SettingsCard } from "../settings-ui";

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
  const touched = !!(values.current || values.next || values.confirm);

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

  const field = (name: Field, label: string, description: string, autoComplete: string, hint?: string) => {
    const id = `password-${name}`;
    const describedBy = errors[name] ? `${id}-error` : hint ? `${id}-hint` : undefined;
    return (
      <SettingRow label={label} htmlFor={id} description={description}>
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
      </SettingRow>
    );
  };

  return (
    <SettingsCard
      icon={LockIcon}
      title="Password"
      description="Change the password you sign in with."
      onSubmit={onSubmit}
      footer={
        <>
          <Button
            type="button"
            variant="outline"
            disabled={!touched || mutation.isPending}
            onClick={() => {
              setValues({ current: "", next: "", confirm: "" });
              setErrors({});
            }}
          >
            Cancel
          </Button>
          <Button type="submit" disabled={mutation.isPending}>
            {mutation.isPending && <CircleNotchIcon className="animate-spin" />}
            Update password
          </Button>
        </>
      }
    >
      {field("current", "Current password", "To confirm it's you.", "current-password")}
      {field("next", "New password", "Pick one you don't use anywhere else.", "new-password", `At least ${MIN_LENGTH} characters.`)}
      {field("confirm", "Confirm new password", "Type the new password again.", "new-password")}
    </SettingsCard>
  );
}
