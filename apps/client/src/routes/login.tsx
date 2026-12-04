import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { CircleNotchIcon, EnvelopeIcon, LockIcon } from "@phosphor-icons/react";
import { Button } from "@/components/ui/button";
import { AuthLayout, AuthField } from "@/components/auth/auth-layout";
import { login } from "@/actions/auth";
import { extractErrorMessage } from "@/actions/api";
import { currentUserQueryOptions } from "@/routes/(app)/route";

export const Route = createFileRoute("/login")({
  // ?email=… comes from the "added to your team" email (and the register page's sign-in link).
  validateSearch: (search: Record<string, unknown>): { redirect?: string; email?: string } => ({
    redirect: typeof search.redirect === "string" ? search.redirect : undefined,
    email: typeof search.email === "string" ? search.email : undefined,
  }),
  component: LoginPage,
});

function LoginPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { redirect, email: linkedEmail } = Route.useSearch();
  const redirectTo = redirect || "/dashboard";
  const [email, setEmail] = useState(linkedEmail ?? "");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);

  const loginMutation = useMutation({
    mutationFn: login,
    onSuccess: () => {
      // The login/register response has no org_id (only /auth/me does), so
      // caching it would send users who already have an org to onboarding.
      // Drop the cached user and let the app shell load the real one.
      queryClient.removeQueries({ queryKey: currentUserQueryOptions.queryKey });
      navigate({ to: redirectTo });
    },
    onError: (err) => setError(extractErrorMessage(err)),
  });

  return (
    <AuthLayout
      title="Welcome back"
      subtitle="Sign in to your account to continue"
      footer={
        <>
          Don't have an account?{" "}
          <Link to="/register" className="font-semibold text-orange-700 hover:underline">
            Create one
          </Link>
        </>
      }
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          setError(null);
          loginMutation.mutate({ email, password });
        }}
        className="flex flex-col gap-4"
      >
        <AuthField
          id="email"
          label="Email"
          icon={EnvelopeIcon}
          type="email"
          placeholder="you@company.com"
          required
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          autoComplete="email"
          autoFocus={!linkedEmail}
        />

        <AuthField
          id="password"
          label="Password"
          icon={LockIcon}
          type="password"
          placeholder="••••••••"
          required
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          autoComplete="current-password"
          autoFocus={!!linkedEmail}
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
          disabled={loginMutation.isPending}
        >
          {loginMutation.isPending && <CircleNotchIcon className="animate-spin" />}
          Sign in
        </Button>
      </form>
    </AuthLayout>
  );
}
