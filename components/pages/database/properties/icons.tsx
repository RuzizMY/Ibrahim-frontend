import {
  ArrowUpRight,
  AtSign,
  Calendar,
  CalendarDays,
  ChartGantt,
  CircleChevronDown,
  CircleDot,
  Clock,
  Hash,
  LayoutGrid,
  Link,
  List,
  Phone,
  Sigma,
  SquareCheck,
  SquareKanban,
  Table,
  Tags,
  Type,
  Users,
  type LucideIcon,
} from "lucide-react";
import type { DbPropertyType, DbViewType } from "@/lib/api";
import type { FieldKind } from "@/lib/page-database/operators";

export const PROPERTY_TYPE_META: Record<DbPropertyType, { label: string; icon: LucideIcon }> = {
  text: { label: "Text", icon: Type },
  number: { label: "Number", icon: Hash },
  select: { label: "Select", icon: CircleChevronDown },
  multiSelect: { label: "Multi-select", icon: Tags },
  status: { label: "Status", icon: CircleDot },
  date: { label: "Date", icon: Calendar },
  person: { label: "Person", icon: Users },
  checkbox: { label: "Checkbox", icon: SquareCheck },
  url: { label: "URL", icon: Link },
  email: { label: "Email", icon: AtSign },
  phone: { label: "Phone", icon: Phone },
  relation: { label: "Relation", icon: ArrowUpRight },
  rollup: { label: "Rollup", icon: Sigma },
};

export const VIEW_TYPE_META: Record<DbViewType, { label: string; icon: LucideIcon }> = {
  table: { label: "Table", icon: Table },
  board: { label: "Board", icon: SquareKanban },
  calendar: { label: "Calendar", icon: CalendarDays },
  timeline: { label: "Timeline", icon: ChartGantt },
  list: { label: "List", icon: List },
  gallery: { label: "Gallery", icon: LayoutGrid },
};

export function FieldIcon({ kind, className }: { kind: FieldKind; className?: string }) {
  const Icon = kind === "title" ? Type : kind === "createdAt" || kind === "updatedAt" ? Clock : PROPERTY_TYPE_META[kind].icon;
  return <Icon className={className ?? "h-3.5 w-3.5 shrink-0 text-muted-foreground"} aria-hidden />;
}
