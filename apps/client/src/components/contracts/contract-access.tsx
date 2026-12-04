import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CircleNotchIcon, UsersThreeIcon } from "@phosphor-icons/react";
import { toast } from "sonner";
import { extractErrorMessage } from "@/actions/api";
import { contractActions, type Assignee, type ContractDocument } from "@/actions/contracts";
import { contractKeys } from "@/actions/hooks/use-contracts";
import { organizationsActions } from "@/actions/organizations";
import { Avatar } from "@/components/base/avatar/avatar";
import { Chip } from "@/components/base/badges/chip";
import { ListSkeleton } from "@/components/base/skeleton/presets";
import { initialsOf } from "@/components/settings/settings-ui";
import { ROLE_CHIP, ROLE_LABELS } from "@/components/settings/team/roles";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { cn } from "@/lib/utils";

/** Up to `max` people as overlapping initials, then "+N". The names are in the title for a hover. */
export function AssigneeStack({ people, max = 3, className }: { people: Assignee[]; max?: number; className?: string }) {
  const shown = people.slice(0, max);
  return (
    <span className={cn("flex items-center -space-x-1.5", className)} title={people.map((p) => p.full_name || p.email).join(", ")}>
      {shown.map((p) => (
        <Avatar
          key={p.id}
          size="sm"
          className="bg-primary/10 text-[10px] text-orange-700 ring-2 ring-card"
          initials={initialsOf(p.full_name || p.email)}
        />
      ))}
      {people.length > max && (
        <span className="flex size-6 items-center justify-center rounded-full bg-muted text-[10px] font-medium tabular-nums ring-2 ring-card">
          +{people.length - max}
        </span>
      )}
    </span>
  );
}

/**
 * FR-ACC-01 on the contract page. Owners pick who else may open the contract; everyone else sees who it's shared
 * with. Owners always see every contract, and whoever uploaded it keeps it.
 */
export function ContractAccess({ contract }: { contract: ContractDocument }) {
  const [open, setOpen] = useState(false);
  const { data: org } = useQuery({ queryKey: ["org", "me"], queryFn: organizationsActions.getMyOrg });
  const isOwner = org?.role === "owner";
  const assignees = contract.assignees ?? [];

  const label = assignees.length ? `Shared with ${assignees.length}` : "Owners only";
  if (!isOwner) {
    return assignees.length ? (
      <span className="flex items-center gap-2 text-sm text-muted-foreground">
        <AssigneeStack people={assignees} />
        {label}
      </span>
    ) : null;
  }
  return (
    <>
      <Button variant="ghost" size="sm" onClick={() => setOpen(true)} title="Choose who works on this contract">
        {assignees.length ? <AssigneeStack people={assignees} /> : <UsersThreeIcon aria-hidden className="size-4" />}
        {assignees.length ? label : "Share"}
      </Button>
      {open && <ShareDialog contract={contract} onClose={() => setOpen(false)} />}
    </>
  );
}

function ShareDialog({ contract, onClose }: { contract: ContractDocument; onClose: () => void }) {
  const queryClient = useQueryClient();
  const { data: members, isLoading, isError, refetch } = useQuery({
    queryKey: ["org", "members"],
    queryFn: organizationsActions.getMembers,
  });
  const initial = new Set((contract.assignees ?? []).map((a) => a.id));
  const [picked, setPicked] = useState<Set<string>>(initial);
  const dirty = picked.size !== initial.size || [...picked].some((id) => !initial.has(id));

  const save = useMutation({
    mutationFn: () => contractActions.setAssignees(contract._id, [...picked]),
    onSuccess: () => {
      toast.success("Access updated");
      void queryClient.invalidateQueries({ queryKey: contractKeys.all });
      onClose();
    },
    onError: (err) => toast.error(extractErrorMessage(err)),
  });

  // Owners and the uploader always have it: shown, ticked, not changeable.
  const fixedReason = (m: { user_id: string; role: string }) =>
    m.role === "owner" ? "Owners see every contract" : m.user_id === contract.created_by ? "Uploaded it" : null;
  const choosable = (members ?? []).filter((m) => !fixedReason(m));

  return (
    <Dialog open onOpenChange={(next) => !next && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Who works on this contract</DialogTitle>
          <DialogDescription>
            Pick the teammates who can open {contract.file_name}. Each one you add gets a notification; anyone you
            remove stops seeing it.
          </DialogDescription>
        </DialogHeader>

        {isLoading && <ListSkeleton label="Loading your team" rows={3} avatar />}
        {isError && (
          <div className="flex items-center justify-between gap-4 text-sm">
            <span className="text-muted-foreground">Couldn't load your team.</span>
            <Button variant="outline" size="sm" onClick={() => refetch()}>
              Retry
            </Button>
          </div>
        )}
        {members && (
          <ul className="flex max-h-80 flex-col gap-1 overflow-y-auto">
            {members.map((m) => {
              const fixed = fixedReason(m);
              const checked = !!fixed || picked.has(m.user_id);
              const id = `share-${m.user_id}`;
              return (
                <li key={m.user_id}>
                  <label
                    htmlFor={id}
                    className={cn(
                      "flex items-center gap-3 rounded-lg px-2 py-2",
                      fixed ? "opacity-70" : "cursor-pointer hover:bg-muted",
                    )}
                  >
                    <Checkbox
                      id={id}
                      checked={checked}
                      disabled={!!fixed}
                      onCheckedChange={(on) =>
                        setPicked((prev) => {
                          const next = new Set(prev);
                          if (on) next.add(m.user_id);
                          else next.delete(m.user_id);
                          return next;
                        })
                      }
                    />
                    <Avatar
                      size="md"
                      className="bg-primary/10 text-xs text-orange-700"
                      initials={initialsOf(m.full_name || m.email)}
                    />
                    <span className="flex min-w-0 flex-1 flex-col">
                      <span dir="auto" className="truncate text-sm font-medium">
                        {m.full_name || m.email}
                      </span>
                      <span className="truncate text-xs text-muted-foreground">{fixed ?? m.email}</span>
                    </span>
                    <Chip color={ROLE_CHIP[m.role]}>{ROLE_LABELS[m.role]}</Chip>
                  </label>
                </li>
              );
            })}
          </ul>
        )}
        {members && choosable.length === 0 && (
          <p className="text-sm text-muted-foreground text-pretty">
            No teammates to share it with yet.{" "}
            <Link to="/settings" search={{ tab: "team" }} className="font-medium text-orange-700 hover:underline">
              Invite people from Settings
            </Link>
            .
          </p>
        )}

        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={() => save.mutate()} disabled={!dirty || save.isPending}>
            {save.isPending && <CircleNotchIcon className="animate-spin" />}
            Save access
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
