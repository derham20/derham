import { useState, type ComponentProps, type ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { EyeIcon, EyeSlashIcon, type Icon as PhosphorIcon } from "@phosphor-icons/react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";
import { t } from "@/i18n";
import { LanguageSwitcher } from "@/components/language-switcher";

interface AuthFieldProps extends Omit<ComponentProps<typeof Input>, "id"> {
  id: string;
  label: string;
  icon: PhosphorIcon;
}

export function AuthField({ id, label, icon: Icon, type, className, ...props }: AuthFieldProps) {
  const [revealed, setRevealed] = useState(false);
  const isPassword = type === "password";

  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={id} className="text-sm font-medium text-foreground/80">
        {label}
      </Label>
      <div className="relative">
        <Icon className="pointer-events-none absolute start-3.5 top-1/2 -translate-y-1/2 size-4 text-muted-foreground" />
        <Input
          id={id}
          type={isPassword && revealed ? "text" : type}
          className={cn("h-11 rounded-xl ps-10", isPassword && "pe-10", className)}
          {...props}
        />
        {isPassword && (
          <button
            type="button"
            onClick={() => setRevealed((r) => !r)}
            aria-pressed={revealed}
            className="absolute end-2.5 top-1/2 -translate-y-1/2 rounded-full p-1 text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-orange-700/60"
          >
            {revealed ? <EyeSlashIcon className="size-4" /> : <EyeIcon className="size-4" />}
            <span className="sr-only">{revealed ? "Hide password" : "Show password"}</span>
          </button>
        )}
      </div>
    </div>
  );
}

interface AuthLayoutProps {
  title: string;
  subtitle: string;
  children: ReactNode;
  footer?: ReactNode;
}

export function AuthLayout({ title, subtitle, children, footer }: AuthLayoutProps) {
  return (
    <div className="min-h-dvh grid md:grid-cols-2">
      {/* Dark ink on the orange fill: white on orange is 2.11:1 (DESIGN.md, the orange rule). */}
      <div className="relative hidden md:flex flex-col justify-between overflow-hidden bg-primary p-12 text-foreground">
        <div
          aria-hidden
          className="absolute -top-24 -end-24 size-96 rounded-full bg-white/10"
        />
        <div
          aria-hidden
          className="absolute bottom-0 start-0 size-72 rounded-full bg-black/10 -translate-x-1/3 translate-y-1/3"
        />

        <Link to="/" className="relative z-10 flex items-center gap-3">
          <div className="size-11 rounded-xl bg-white flex items-center justify-center shadow-island">
            <img src="/logo-square.svg" alt="" className="size-7" />
          </div>
          <span className="font-title font-bold text-lg">Derham</span>
        </Link>

        <div className="relative z-10 max-w-md flex flex-col gap-4">
          <p className="font-title text-4xl font-bold leading-tight text-balance">
            {t("auth.layout.headline")}
          </p>
          <p className="text-foreground/80 text-lg text-pretty">
            {t("auth.layout.pitch")}
          </p>
        </div>

        <p className="relative z-10 text-sm text-foreground/70">
          © {new Date().getFullYear()} Derham
        </p>
      </div>

      <div className="relative flex flex-col justify-center px-6 py-8 sm:px-12 lg:px-16 md:overflow-hidden">
        <div
          aria-hidden
          className="hidden md:block absolute -top-32 -start-32 size-96 rounded-full bg-primary/5 blur-2xl"
        />
        <div
          aria-hidden
          className="hidden md:block absolute bottom-0 end-0 size-80 rounded-full bg-secondary/10 blur-2xl"
        />

        <LanguageSwitcher className="relative z-10 mx-auto mb-4 w-full max-w-md justify-end" />

        {/* The auth card (ported from BoardUI's auth-card): an island holding title, form and footer. */}
        <div className="relative mx-auto w-full max-w-md rounded-xl border bg-card p-6 shadow-island sm:p-8">
          <Link to="/" className="mb-6 flex md:hidden">
            <img src="/logo.svg" alt="Derham" className="h-8" />
          </Link>

          <div className="mb-6 flex flex-col gap-1">
            <h1 className="font-title text-2xl font-bold tracking-tight text-balance">{title}</h1>
            <p className="text-sm text-muted-foreground text-pretty">{subtitle}</p>
          </div>

          {children}

          {footer && (
            <div className="mt-6 border-t pt-6 text-center text-sm text-muted-foreground">
              {footer}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
