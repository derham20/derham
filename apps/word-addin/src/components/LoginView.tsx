import { useState, type FormEvent } from "react";
import { ArrowSquareOutIcon, CircleNotchIcon, LockKeyIcon, WarningCircleIcon } from "@phosphor-icons/react";
import { extractErrorMessage, WEB_APP_URL } from "@/actions/api";
import { login, type User } from "@/actions/auth";
import { Button, IslandCard } from "@/components/ui/primitives";

interface LoginViewProps {
  onSuccess: (user: User) => void;
  missingOrgUser?: User | null;
  onSwitchAccount?: () => void;
}

export function LoginView({ onSuccess, missingOrgUser, onSwitchAccount }: LoginViewProps) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (missingOrgUser) {
    return (
      <div className="flex min-h-full flex-col justify-center p-3">
        <IslandCard className="space-y-3">
          <div className="flex items-center gap-2">
            <img src="/logo-square.svg" alt="Derham" className="size-7 shrink-0" />
            <div>
              <h1 className="font-title text-base font-bold">Organization required</h1>
              <p className="text-xs text-muted-foreground">{missingOrgUser.email}</p>
            </div>
          </div>
          <p className="text-xs leading-relaxed text-muted-foreground">
            Your Derham account does not belong to an organization yet. Create or join an organization in the web
            app before analyzing contracts in Word.
          </p>
          <div className="flex flex-col gap-2">
            <a
              href={`${WEB_APP_URL}/onboarding`}
              target="_blank"
              rel="noreferrer"
              className="inline-flex h-9 w-full items-center justify-center gap-1.5 rounded-full bg-gradient-to-b from-orange-500 to-orange-600 px-4 text-xs font-medium text-white hover:from-orange-400 hover:to-orange-500"
            >
              Complete onboarding in Derham
              <ArrowSquareOutIcon className="size-3.5" />
            </a>
            {onSwitchAccount && (
              <Button variant="outline" size="sm" onClick={onSwitchAccount} className="w-full">
                Use another account
              </Button>
            )}
          </div>
        </IslandCard>
      </div>
    );
  }

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!email.trim() || !password) return;
    setPending(true);
    setError(null);
    try {
      const user = await login({ email: email.trim(), password });
      onSuccess(user);
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setPending(false);
    }
  };

  return (
    <div className="flex min-h-full flex-col justify-center p-3">
      <IslandCard className="space-y-4">
        <div className="flex items-center gap-2.5">
          <img src="/logo-square.svg" alt="Derham" className="size-8 shrink-0" />
          <div>
            <h1 className="font-title text-base font-bold leading-tight text-foreground">Derham for Word</h1>
            <p className="text-xs text-muted-foreground">Algerian contract compliance & AI review</p>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="space-y-3">
          <div className="space-y-1">
            <label htmlFor="login-email" className="block text-xs font-medium text-foreground">
              Work email
            </label>
            <input
              id="login-email"
              type="email"
              required
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="counsel@company.dz"
              className="h-9 w-full rounded-xl border border-input bg-white px-3 text-xs outline-none transition focus:border-orange-500 focus:ring-2 focus:ring-orange-500/20"
            />
          </div>

          <div className="space-y-1">
            <label htmlFor="login-password" className="block text-xs font-medium text-foreground">
              Password
            </label>
            <input
              id="login-password"
              type="password"
              required
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••••"
              className="h-9 w-full rounded-xl border border-input bg-white px-3 text-xs outline-none transition focus:border-orange-500 focus:ring-2 focus:ring-orange-500/20"
            />
          </div>

          {error && (
            <div
              role="alert"
              className="flex items-start gap-1.5 rounded-xl border border-red-200 bg-red-50 px-2.5 py-2 text-xs text-red-700"
            >
              <WarningCircleIcon className="mt-0.5 size-3.5 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <Button type="submit" disabled={pending} className="w-full">
            {pending ? (
              <>
                <CircleNotchIcon className="size-4 animate-spin" />
                Signing in…
              </>
            ) : (
              <>
                <LockKeyIcon className="size-4" />
                Sign in to Derham
              </>
            )}
          </Button>
        </form>

        <p className="text-center text-[11px] text-muted-foreground">
          Need an account?{" "}
          <a
            href={`${WEB_APP_URL}/register`}
            target="_blank"
            rel="noreferrer"
            className="font-medium text-orange-700 hover:underline"
          >
            Sign up in Derham Web
          </a>
        </p>
      </IslandCard>
    </div>
  );
}
