"use client";

// BURPSUITE Phase 6 — a tester saw something in an exchange: file it. The
// exchange becomes the finding's evidence; the category gives it its OWASP
// mapping and its fix steps.
import { useState } from "react";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { toast } from "@/components/api/toast";
import { useFileSecurityFinding } from "@/hooks/api/useSecurity";
import { isApiError } from "@/lib/api/errors";
import type { SecurityCheckCategory, SecurityConfidence, SecurityExchangeBrief, SecurityFinding, SecuritySeverity } from "@/lib/api/endpoints/security";
import { CATEGORY_LABEL, CONFIDENCE_HINT, SECURITY_DIALOG_WIDE, SEVERITIES, categoryLabel } from "./shared";

const CATEGORIES = Object.keys(CATEGORY_LABEL) as SecurityCheckCategory[];
const CONFIDENCES: SecurityConfidence[] = ["high", "medium", "low"];
// what a person can say about a request they sent, rather than about a specification
const CONFIDENCE_WORDS: Record<SecurityConfidence, string> = { high: "Reproduced", medium: CONFIDENCE_HINT.medium, low: "A hunch worth recording" };

export function ExchangeFindingDialog({
  exchange,
  onFiled,
  onClose,
}: {
  exchange: SecurityExchangeBrief;
  onFiled: (finding: SecurityFinding) => void;
  onClose: () => void;
}) {
  const file = useFileSecurityFinding();
  const [title, setTitle] = useState("");
  const [category, setCategory] = useState<SecurityCheckCategory>("auth_enforcement");
  const [severity, setSeverity] = useState<SecuritySeverity>("medium");
  const [confidence, setConfidence] = useState<SecurityConfidence>("medium");
  const [impact, setImpact] = useState("");

  const submit = () =>
    file.mutate(
      { id: exchange.id, body: { title: title.trim(), category, severity, confidence, impact: impact.trim() } },
      {
        onSuccess: (res) => {
          toast.success(res.created ? "Finding filed" : "Already on file — marked as seen again");
          onFiled(res.finding);
        },
        onError: (err) => toast.error(isApiError(err) ? err.message : "Could not file the finding"),
      },
    );

  return (
    <Dialog open onOpenChange={(next) => !next && !file.isPending && onClose()}>
      <DialogContent className={SECURITY_DIALOG_WIDE}>
        <DialogHeader>
          <DialogTitle>Report an issue</DialogTitle>
          <DialogDescription>
            <span className="font-mono">
              {exchange.method} {exchange.path}
            </span>{" "}
            — the request and its response are attached as evidence.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3">
          <div className="space-y-1.5">
            <Label htmlFor="finding-title">What did you see?</Label>
            <Input id="finding-title" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={300} placeholder="Order details are returned for another customer's id" autoFocus />
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="space-y-1.5">
              <Label>Kind</Label>
              <Select value={category} onValueChange={(v) => v && setCategory(v as SecurityCheckCategory)}>
                <SelectTrigger className="h-8 text-xs">
                  <SelectValue>{(v: string) => categoryLabel(v)}</SelectValue>
                </SelectTrigger>
                <SelectContent>
                  {CATEGORIES.map((c) => (
                    <SelectItem key={c} value={c}>
                      {CATEGORY_LABEL[c]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label>Severity</Label>
              <Select value={severity} onValueChange={(v) => v && setSeverity(v as SecuritySeverity)}>
                <SelectTrigger className="h-8 text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {SEVERITIES.map((s) => (
                    <SelectItem key={s} value={s}>
                      {s}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label>Confidence</Label>
              <Select value={confidence} onValueChange={(v) => v && setConfidence(v as SecurityConfidence)}>
                <SelectTrigger className="h-8 text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {CONFIDENCES.map((c) => (
                    <SelectItem key={c} value={c}>
                      {c}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
          <p className="text-xs text-fg-subtle">{CONFIDENCE_WORDS[confidence]}.</p>
          <div className="space-y-1.5">
            <Label htmlFor="finding-impact">Why it matters (optional)</Label>
            <Textarea id="finding-impact" value={impact} onChange={(e) => setImpact(e.target.value)} maxLength={4000} rows={3} className="text-xs" />
          </div>
          <p className="text-xs text-fg-subtle">
            One finding per kind and endpoint: filing the same thing again marks it as seen again and keeps its triage decision.
          </p>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={file.isPending}>
            Cancel
          </Button>
          <Button onClick={submit} disabled={!title.trim() || file.isPending}>
            {file.isPending && <Loader2 className="mr-1.5 size-3.5 animate-spin" />}
            File finding
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
