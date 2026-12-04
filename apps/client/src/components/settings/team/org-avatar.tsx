import { useRef } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { CameraIcon, CircleNotchIcon, TrashIcon } from "@phosphor-icons/react";
import { toast } from "sonner";
import { Avatar } from "@/components/base/avatar/avatar";
import { Button } from "@/components/ui/button";
import { organizationsActions, orgAvatarSrc, type Organization } from "@/actions/organizations";
import { extractErrorMessage } from "@/actions/api";

const TYPES = ["image/png", "image/jpeg", "image/webp"];
const MAX_BYTES = 2 * 1024 * 1024;

/** The organisation's picture (or its initial), with change and remove for owners. */
export function OrgAvatar({ org, canEdit }: { org: Organization; canEdit: boolean }) {
  const queryClient = useQueryClient();
  const inputRef = useRef<HTMLInputElement>(null);

  const onSaved = (saved: Organization) => queryClient.setQueryData(["org", "me"], saved);
  const upload = useMutation({
    mutationFn: organizationsActions.setAvatar,
    onSuccess: (saved) => {
      onSaved(saved);
      toast.success("Organisation picture updated");
    },
    onError: (err) => toast.error(extractErrorMessage(err)),
  });
  const remove = useMutation({
    mutationFn: organizationsActions.removeAvatar,
    onSuccess: (saved) => {
      onSaved(saved);
      toast.success("Organisation picture removed");
    },
    onError: (err) => toast.error(extractErrorMessage(err)),
  });
  const busy = upload.isPending || remove.isPending;

  const pick = (file: File | undefined) => {
    if (!file) return;
    // The server checks again (by the file's bytes): this only spares a pointless upload.
    if (!TYPES.includes(file.type)) return toast.error("Choose a PNG, JPEG or WebP image");
    if (file.size > MAX_BYTES) return toast.error("The picture is too large (max 2 MB)");
    upload.mutate(file);
  };

  return (
    <div className="flex items-center gap-4">
      <Avatar
        size="lg"
        className="size-16 bg-primary text-2xl text-foreground"
        src={orgAvatarSrc(org)}
        alt={`${org.name} picture`}
        initials={org.name.trim().charAt(0).toUpperCase() || "?"}
      />
      <div className="flex min-w-0 flex-col gap-1.5">
        {canEdit ? (
          <>
            <div className="flex flex-wrap items-center gap-2">
              <input
                ref={inputRef}
                type="file"
                accept={TYPES.join(",")}
                className="hidden"
                onChange={(e) => {
                  pick(e.target.files?.[0]);
                  e.target.value = ""; // picking the same file again still uploads it
                }}
              />
              <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => inputRef.current?.click()}>
                {upload.isPending ? <CircleNotchIcon className="animate-spin" /> : <CameraIcon />}
                {org.avatar_url ? "Change picture" : "Add picture"}
              </Button>
              {org.avatar_url && (
                <Button type="button" variant="ghost" size="sm" disabled={busy} onClick={() => remove.mutate()}>
                  {remove.isPending ? <CircleNotchIcon className="animate-spin" /> : <TrashIcon />}
                  Remove
                </Button>
              )}
            </div>
            <p className="text-xs text-muted-foreground">PNG, JPEG or WebP, up to 2 MB.</p>
          </>
        ) : (
          <p className="text-sm text-muted-foreground text-pretty">Only owners can change the picture.</p>
        )}
      </div>
    </div>
  );
}
