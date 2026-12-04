import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { CircleNotchIcon, EnvelopeIcon, LockIcon, UserIcon } from "@phosphor-icons/react";
import { Button } from "@/components/ui/button";
import { AuthLayout, AuthField } from "@/components/auth/auth-layout";
import { register } from "@/actions/auth";
import { extractErrorMessage } from "@/actions/api";
import { currentUserQueryOptions } from "@/routes/(app)/route";

export const Route = createFileRoute("/register")({
  component: RegisterPage,
});

function RegisterPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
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
      navigate({ to: user.joined_org ? "/dashboard" : "/onboarding" });
    },
    onError: (err) => setError(extractErrorMessage(err)),
  });

  return (
    <AuthLayout
      title="Create your account"
      subtitle="Start managing contracts with AI"
      footer={
        <>
          Already have an account?{" "}
          <Link to="/login" className="font-semibold text-orange-700 hover:underline">
            Sign in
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
          label="Full name"
          icon={UserIcon}
          placeholder="Jane Cooper"
          required
          value={fullName}
          onChange={(e) => setFullName(e.target.value)}
          autoComplete="name"
          autoFocus
        />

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
        />

        <AuthField
          id="password"
          label="Password"
          icon={LockIcon}
          type="password"
          placeholder="At least 8 characters"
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
          Create account
        </Button>
      </form>
    </AuthLayout>
  );
}
