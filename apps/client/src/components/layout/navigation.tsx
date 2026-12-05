import { Fragment } from "react";
import { Link, useLocation, useNavigate } from "@tanstack/react-router";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ChatCircleDotsIcon, ClipboardTextIcon, GearIcon, MoonIcon, PlusIcon, ScalesIcon, SignOutIcon, SquaresFourIcon, SunIcon, UserIcon } from "@phosphor-icons/react";
import { setThemeChoice, useTheme } from "@/lib/theme";
import logo from "@/assets/logo-square.svg";
import { NavItem } from "@/components/layout/nav-item";
import { logout } from "@/actions/auth";
import { clearChatThreads } from "@/actions/hooks/use-chat-threads";
import { t } from "@/i18n";

// Labels are translation keys, read at render (the menu follows the language).
const topNavItems = [
  {
    icon: SquaresFourIcon,
    label: "nav.dashboard",
    to: "/dashboard",
  },
  {
    icon: ClipboardTextIcon,
    label: "nav.contracts",
    to: "/contracts",
  },
  {
    icon: ScalesIcon,
    label: "nav.policies",
    to: "/policies",
  },
  {
    icon: ChatCircleDotsIcon,
    label: "nav.aiChat",
    to: "/ai-chat",
  },
  {
    icon: GearIcon,
    label: "nav.settings",
    to: "/settings",
  },
] as const;

const bottomNavItems = [
  {
    icon: UserIcon,
    label: "nav.profile",
    to: "/profile",
  },
] as const;

/** Light or dark, one tap (Settings → Preferences also offers "System"). */
function ThemeToggle() {
  const { resolved } = useTheme();
  const next = resolved === "dark" ? "light" : "dark";
  const label = next === "dark" ? t("theme.toDark") : t("theme.toLight");
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      onClick={() => setThemeChoice(next)}
      className="text-muted-foreground transition-colors duration-300 hover:text-foreground focus-visible:rounded-full focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
    >
      {resolved === "dark" ? <SunIcon className="size-6" /> : <MoonIcon className="size-6" />}
    </button>
  );
}

export function Navigation() {
  const location = useLocation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const logoutMutation = useMutation({
    mutationFn: logout,
    onSuccess: () => {
      queryClient.removeQueries({ queryKey: ["auth", "me"] });
      clearChatThreads(queryClient);
      navigate({ to: "/login" });
    },
  });

  return (
    <aside className="flex flex-col gap-4 justify-between h-full">
      <nav className="rounded-full bg-card p-4 shadow-island border">
        <ul className="flex flex-col gap-6 text-sm pb-6">
          <li>
            <Link to="/">
              <img
                src={logo}
                alt={t("nav.home")}
                className="size-6 scale-135 contrast-125"
              />
            </Link>
          </li>
          {topNavItems.map((item) => (
            <NavItem
              key={item.to}
              icon={item.icon}
              label={t(item.label)}
              to={item.to}
              active={location.pathname === item.to}
            />
          ))}
          <li>
            <Link to="/contracts/create" aria-label={t("nav.newContract")} title={t("nav.newContract")}>
              <button className="rounded-full bg-primary text-primary-foreground hover:bg-primary/90 p-1 scale-115 cursor-pointer">
                <PlusIcon className="size-4" weight="bold" />
              </button>
            </Link>
          </li>
        </ul>
      </nav>
      <nav className="rounded-full bg-card p-4 shadow-island border">
        <ul className="flex flex-col gap-4 text-sm">
          {bottomNavItems.map((item) => (
            <Fragment key={item.to}>
              <NavItem
                icon={item.icon}
                label={t(item.label)}
                to={item.to}
                active={location.pathname === item.to}
              />
              <hr />
            </Fragment>
          ))}
          <li className="flex justify-center">
            <ThemeToggle />
          </li>
          <li className="flex justify-center">
            <button
              type="button"
              title={t("nav.logout")}
              onClick={() => logoutMutation.mutate()}
              disabled={logoutMutation.isPending}
              className="text-muted-foreground hover:text-foreground transition-colors duration-300 disabled:opacity-50"
            >
              <SignOutIcon className="size-6" />
              <span className="sr-only">{t("nav.logout")}</span>
            </button>
          </li>
        </ul>
      </nav>
    </aside>
  );
}
