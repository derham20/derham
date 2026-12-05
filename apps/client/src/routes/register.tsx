import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { redirectIfSignedIn } from "@/actions/hooks/use-signed-in";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { CircleNotchIcon, EnvelopeIcon, LockIcon, UserIcon } from "@phosphor-icons/react";
import { Button } from "@/components/ui/button";
import { AuthLayout, AuthField } from "@/components/auth/auth-layout";
import { register } from "@/actions/auth";
import { extractErrorMessage } from "@/actions/api";
import { currentUserQueryOptions } from "@/routes/(app)/route";
import { toast } from "sonner";
import { t } from "@/i18n";

// The invite email links here with ?email=…&invite=1: the account must use the invited address to join.
export const Route = createFileRoute("/register")({
  validateSearch: (search: Record<string, unknown>): { email?: string; invite?: boolean } => ({
    email: typeof search.email === "string" ? search.email : undefined,
    invite: search.invite === 1 || search.invite === "1" || search.invite === true ? true : undefined,
  }),
  // An invite link still shows the form: the invite can be for another address than the one signed in.
  beforeLoad: ({ context, search }) => (search.invite ? undefined : redirectIfSignedIn(context.queryClient)),
  component: RegisterPage,
});

function RegisterPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [fullName, setFullName] = useState("");
  const { email: invitedEmail, invite } = Route.useSearch();
  const [email, setEmail] = useState(invitedEmail ?? "");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);

  const registerMutation = useMutation({
    mutationFn: register,
    onSuccess: (user) => {
      // The login/register response has no org_id (only /auth/me does), so
      // caching it would send users who already have an org to onboarding.
      // Drop the cached user and let the app shell load the real one.
      queryClient.removeQueries({ queryKey: currentUserQueryOptions.queryKey });
      // Invited teammates auto-join an existing org on registration — skip
      // straight to the dashboard instead of asking them to create one.
      if (user.joined_org) toast.success(t("auth.register.joined"));
      else if (invite) toast.info(t("auth.register.inviteInactive"));
      navigate({ to: user.joined_org ? "/dashboard" : "/onboarding" });
    },
    onError: (err) => setError(extractErrorMessage(err)),
  });

  return (
    <AuthLayout
      title={invite ? t("auth.register.joinTitle") : t("auth.register.title")}
      subtitle={
        invite
          ? t("auth.register.joinSubtitle")
          : t("auth.register.subtitle")
      }
      footer={
        <>
          {t("auth.register.haveAccount")}{" "}
          <Link to="/login" search={{ email: email || undefined }} className="font-semibold text-orange-700 hover:underline">
            {t("auth.login.submit")}
          </Link>
        </>
      }
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          setError(null);
          registerMutation.mutate({ email, password, full_name: fullName });
        }}
        className="flex flex-col gap-4"
      >
        <AuthField
          id="full_name"
          label={t("auth.fullName")}
          icon={UserIcon}
          placeholder={t("auth.fullNamePlaceholder")}
          required
          value={fullName}
          onChange={(e) => setFullName(e.target.value)}
          autoComplete="name"
          autoFocus
        />

        <AuthField
          id="email"
          label={t("auth.email")}
          icon={EnvelopeIcon}
          type="email"
          placeholder={t("auth.emailPlaceholder")}
          required
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          autoComplete="email"
        />

        <AuthField
          id="password"
          label={t("auth.password")}
          icon={LockIcon}
          type="password"
          placeholder={t("auth.passwordHint")}
          required
          minLength={8}
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          autoComplete="new-password"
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
          disabled={registerMutation.isPending}
        >
          {registerMutation.isPending && <CircleNotchIcon className="animate-spin" />}
          {t("auth.register.submit")}
        </Button>
      </form>
    </AuthLayout>
  );
}
