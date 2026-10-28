"use client";

import { Fragment } from "react";
import { Check, ChevronRight, Loader2, Menu } from "lucide-react";
import Image from "next/image";
import { usePathname, useRouter } from "next/navigation";
import { KillSwitchIndicator } from "@/components/remediation/KillSwitch";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { ThemeToggle } from "@/components/layout/ThemeToggle";
import { AppLauncher } from "@/components/layout/AppLauncher";
import { NetworkStatus } from "@/components/layout/NetworkStatus";
import { navCrumbs } from "@/components/layout/Sidebar";
import { useAuth } from "@/components/providers/AuthProvider";
import { useLogout } from "@/hooks/api/useAuth";
import { useLayoutStore } from "@/lib/store";
import { cn } from "@/lib/utils";

function initials(name: string | undefined, email: string | undefined): string {
  const src = (name || email || "?").trim();
  const parts = src.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
  return src.slice(0, 2).toUpperCase();
}

export function Topbar() {
  const router = useRouter();
  const pathname = usePathname();
  const crumbs = navCrumbs(pathname);
  const { user, workspaces, activeWorkspaceId, switchWorkspace } = useAuth();
  const logout = useLogout();
  const assistantOpen = useLayoutStore((s) => s.isAssistantDockOpen);
  const toggleAssistant = useLayoutStore((s) => s.toggleAssistantDock);
  const setMobileNavOpen = useLayoutStore((s) => s.setMobileNavOpen);

  const handleLogout = async () => {
    const { redirectUrl } = await logout.mutateAsync();
    // An SSO session also has to end at the provider, or "Sign in" signs straight
    // back in. `signedOut` keeps an auto-login page from doing exactly that.
    window.location.assign(redirectUrl ?? "/login?signedOut=1");
  };

  return (
    <header className="app-type sticky top-0 z-20 flex h-[50px] shrink-0 items-center justify-between gap-2 border-b border-border bg-background px-3 sm:gap-3 sm:px-4.5">
      <div className="flex min-w-0 items-center gap-2 sm:gap-4 md:flex-1">
        <Button
          variant="ghost"
          size="icon"
          title="Open menu"
          aria-label="Open menu"
          onClick={() => setMobileNavOpen(true)}
          className="h-8 w-8 text-muted-foreground hover:bg-muted hover:text-foreground md:hidden"
        >
          <Menu className="size-5" />
        </Button>
        <div className="hidden w-44 shrink-0 md:block">
          <Select
            value={activeWorkspaceId ?? null}
            onValueChange={(v) => v && switchWorkspace(v)}
          >
            <SelectTrigger className="h-8 w-full text-sm">
              <SelectValue placeholder="Select workspace" />
            </SelectTrigger>
            <SelectContent>
              {workspaces.map((ws) => (
                <SelectItem key={ws.id} value={ws.id}>
                  {ws.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        {/* Where you are, named the way the sidebar names it. */}
        {crumbs.length > 0 && (
          <nav aria-label="Breadcrumb" className="hidden min-w-0 items-center gap-1.5 text-sm lg:flex">
            {crumbs.map((c, i) => (
              <Fragment key={i}>
                {i > 0 && <ChevronRight className="size-3.5 shrink-0 text-muted-foreground" />}
                <span className={cn("truncate", i === crumbs.length - 1 ? "font-medium text-foreground" : "text-muted-foreground")}>{c}</span>
              </Fragment>
            ))}
          </nav>
        )}
      </div>

      <div className="flex min-w-0 flex-1 items-center justify-end gap-1 sm:gap-2">
        {/* PLAN_2 §2.6: only rendered while automated actuation is halted, so its
            presence is the signal — an always-on "actuation: live" chip would be noise. */}
        <KillSwitchIndicator />

        <NetworkStatus />

        {/* The assistant, docked in the corner. It carries the page it was opened
            from as its scope (see AssistantDock), so it is the same scoped
            conversation an "Explain this" button opens — not a second one. */}
        <Button
          variant="ghost"
          size="icon"
          title="Ask Ibrahim about this page"
          aria-label="Ask Ibrahim about this page"
          aria-pressed={assistantOpen}
          onClick={toggleAssistant}
          className={cn(
            "h-8 w-8 hover:bg-muted",
            assistantOpen && "bg-muted ring-1 ring-border-strong",
          )}
        >
          <Image
            src="/logo_ibrahim.png"
            alt=""
            width={64}
            height={64}
            className="h-5 w-5 rounded-md object-cover"
          />
        </Button>

        <ThemeToggle />

        {/* Pages, Integrations, Build, Visualization, Security, ML and Docs live here, not in the sidebar. */}
        <AppLauncher />

        <DropdownMenu>
          <DropdownMenuTrigger className="relative h-8 w-8 rounded-full outline-none">
            <Avatar className="size-8">
              <AvatarFallback className="bg-muted text-xs font-medium text-foreground">
                {initials(user?.name, user?.email)}
              </AvatarFallback>
            </Avatar>
          </DropdownMenuTrigger>
          <DropdownMenuContent className="w-56" align="end">
            <DropdownMenuLabel className="font-normal">
              <div className="flex flex-col space-y-1">
                <p className="text-sm font-medium leading-none">{user?.name ?? "Account"}</p>
                <p className="text-xs leading-none text-muted-foreground">
                  {user?.email ?? ""}
                </p>
              </div>
            </DropdownMenuLabel>
            <DropdownMenuSeparator />
            {/* The topbar's workspace picker is hidden below `md`; the switch lives here instead. */}
            {workspaces.length > 1 && (
              <div className="md:hidden">
                <DropdownMenuLabel className="text-xs font-normal text-fg-subtle">Workspace</DropdownMenuLabel>
                {workspaces.map((ws) => (
                  <DropdownMenuItem key={ws.id} onClick={() => switchWorkspace(ws.id)}>
                    <span className="truncate">{ws.name}</span>
                    {ws.id === activeWorkspaceId && <Check className="ml-auto h-3.5 w-3.5" />}
                  </DropdownMenuItem>
                ))}
                <DropdownMenuSeparator />
              </div>
            )}
            <DropdownMenuItem onClick={() => router.push("/settings")}>Settings</DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={handleLogout} disabled={logout.isPending}>
              {logout.isPending && <Loader2 className="mr-2 h-3.5 w-3.5 animate-spin" />}
              Log out
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </header>
  );
}
