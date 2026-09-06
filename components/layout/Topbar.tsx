"use client";

import { Bell, Loader2 } from "lucide-react";
import Image from "next/image";
import { useRouter } from "next/navigation";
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
import { NetworkStatus } from "@/components/layout/NetworkStatus";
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
  const { user, workspaces, activeWorkspaceId, switchWorkspace } = useAuth();
  const logout = useLogout();
  const assistantOpen = useLayoutStore((s) => s.isAssistantDockOpen);
  const toggleAssistant = useLayoutStore((s) => s.toggleAssistantDock);

  const handleLogout = async () => {
    await logout.mutateAsync();
    router.replace("/login");
  };

  return (
    <header className="app-type flex h-14 shrink-0 items-center justify-between gap-4 bg-transparent px-4 lg:px-6">
      <div className="flex items-center gap-4 flex-1">
        <div className="w-48 hidden md:block">
          <Select
            value={activeWorkspaceId ?? null}
            onValueChange={(v) => v && switchWorkspace(v)}
          >
            <SelectTrigger className="h-8 w-full rounded-full border-border/70 bg-card/60 text-xs backdrop-blur">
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
      </div>

      <div className="flex items-center gap-2 flex-1 justify-end">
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
            "h-8 w-8 rounded-full hover:bg-accent",
            assistantOpen && "bg-primary/15 ring-2 ring-primary/40",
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

        <Button variant="ghost" size="icon" className="h-8 w-8 rounded-full relative hover:bg-accent">
          <Bell className="h-4 w-4" />
          <span className="absolute top-1.5 right-1.5 h-2 w-2 rounded-full bg-destructive ring-2 ring-background"></span>
        </Button>

        <DropdownMenu>
          <DropdownMenuTrigger className="relative h-8 w-8 rounded-full outline-none">
            <Avatar className="h-8 w-8 ring-2 ring-primary/30">
              <AvatarFallback className="bg-primary/15 text-primary text-xs font-semibold">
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
