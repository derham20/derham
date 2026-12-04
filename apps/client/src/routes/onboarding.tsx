import { createFileRoute, redirect, useNavigate } from "@tanstack/react-router";
import { currentUserQueryOptions } from "@/routes/(app)/route";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { BuildingsIcon, CircleNotchIcon, UserPlusIcon, XIcon } from "@phosphor-icons/react";
import { Button } from "@/components/ui/button";
import { AuthLayout, AuthField } from "@/components/auth/auth-layout";
import { organizationsActions } from "@/actions/organizations";
import { extractErrorMessage } from "@/actions/api";
import { parseEmails, summarizeInvites } from "@/lib/invites";
import { toast } from "sonner";

export const Route = createFileRoute("/onboarding")({
  // Only for a signed-in user without an org: a member landing here (back button, stale cache) would get
  // 409 "You already belong to an organisation" on Continue.
  beforeLoad: async ({ context }) => {
    let user;
    try {
      user = await context.queryClient.fetchQuery(currentUserQueryOptions);
    } catch {
      throw redirect({ to: "/login" });
    }
    if (user.org_id) throw redirect({ to: "/dashboard" });
  },
  component: OnboardingPage,
});

type Step = "org" | "invite";

function OnboardingPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [step, setStep] = useState<Step>("org");
  const [orgName, setOrgName] = useState("");
  const [emailInput, setEmailInput] = useState("");
  const [emails, setEmails] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);

  const createOrgMutation = useMutation({
    mutationFn: () => organizationsActions.createOrg(orgName),
    onSuccess: () => {
      // The cached /auth/me still has org_id: null, which would bounce the app shell back here.
      queryClient.removeQueries({ queryKey: ["auth", "me"] });
      setStep("invite");
    },
    onError: (err) => setError(extractErrorMessage(err)),
  });

  const inviteMutation = useMutation({
    mutationFn: (list: string[]) => organizationsActions.inviteTeam(list),
    onSuccess: (data) => {
      const { done, skipped } = summarizeInvites(data.results);
      if (done) toast.success(done);
      if (skipped) toast.warning(skipped);
      navigate({ to: "/dashboard" });
    },
    onError: (err) => setError(extractErrorMessage(err)),
  });

  /** Moves what's typed into the list; returns the emails it added, or null when some of it isn't an email. */
  const addEmail = (): string[] | null => {
    const { valid, invalid } = parseEmails(emailInput, emails);
    setEmails((prev) => [...prev, ...valid]);
    setEmailInput(invalid.join(", "));
    setError(invalid.length ? `Not an email: ${invalid.join(", ")}` : null);
    return invalid.length ? null : valid;
  };

  // An email typed but not yet added is sent too, instead of being silently dropped.
  const send = () => {
    const pending = addEmail();
    if (pending === null) return;
    const list = [...emails, ...pending];
    if (list.length > 0) inviteMutation.mutate(list);
  };

  if (step === "org") {
    return (
      <AuthLayout
        title="Create your organization"
        subtitle="Step 1 of 2 — you can rename this later"
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            setError(null);
            createOrgMutation.mutate();
          }}
          className="flex flex-col gap-4"
        >
          <AuthField
            id="org_name"
            label="Organization name"
            icon={BuildingsIcon}
            placeholder="Acme Legal Team"
            required
            value={orgName}
            onChange={(e) => setOrgName(e.target.value)}
            autoFocus
          />

          {error && (
            <p role="alert" className="text-sm text-destructive bg-destructive/10 rounded-lg px-3 py-2">
              {error}
            </p>
          )}

          <Button
            type="submit"
            size="lg"
            className="w-full h-11 rounded-xl font-bold text-foreground"
            disabled={createOrgMutation.isPending}
          >
            {createOrgMutation.isPending && <CircleNotchIcon className="animate-spin" />}
            Continue
          </Button>
        </form>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout
      title="Invite your team"
      subtitle="Step 2 of 2 — optional, you can invite people later from Settings"
    >
      <div className="flex flex-col gap-4">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            addEmail();
          }}
          className="flex gap-2"
        >
          <div className="flex-1">
            <AuthField
              id="invite_email"
              label="Teammate's email"
              icon={UserPlusIcon}
              type="text"
              inputMode="email"
              placeholder="teammate@company.com, another@company.com"
              value={emailInput}
              onChange={(e) => setEmailInput(e.target.value)}
            />
          </div>
          <Button type="submit" variant="outline" className="self-end h-11">
            Add
          </Button>
        </form>

        {emails.length > 0 && (
          <ul className="flex flex-col gap-1.5">
            {emails.map((email) => (
              <li
                key={email}
                className="flex items-center justify-between rounded-lg bg-muted px-3 py-2 text-sm"
              >
                <span className="min-w-0 truncate">{email}</span>
                <button
                  type="button"
                  aria-label={`Remove ${email}`}
                  onClick={() => setEmails((prev) => prev.filter((e) => e !== email))}
                  className="rounded-full text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-orange-700/60"
                >
                  <XIcon className="size-4" />
                </button>
              </li>
            ))}
          </ul>
        )}

        {error && (
          <p role="alert" className="text-sm text-destructive bg-destructive/10 rounded-lg px-3 py-2">
            {error}
          </p>
        )}

        <div className="flex gap-3">
          <Button
            type="button"
            variant="outline"
            className="flex-1 h-11 rounded-xl"
            onClick={() => navigate({ to: "/dashboard" })}
            disabled={inviteMutation.isPending}
          >
            Skip for now
          </Button>
          <Button
            type="button"
            className="flex-1 h-11 rounded-xl font-bold text-foreground"
            onClick={send}
            disabled={inviteMutation.isPending || (emails.length === 0 && !emailInput.trim())}
          >
            {inviteMutation.isPending && <CircleNotchIcon className="animate-spin" />}
            Send invites
          </Button>
        </div>
      </div>
    </AuthLayout>
  );
}
