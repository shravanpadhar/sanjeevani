"use client";
import Link from "next/link";
import { X } from "lucide-react";
import { Card } from "@/components/ui";

export function GuidedDemo({ onClose, firstIncident }: { onClose: () => void; firstIncident?: string }) {
  return (
    <Card className="border-accent bg-accent/5" aria-label="Guided demo">
      <div className="flex items-start gap-3">
        <ol className="flex-1 space-y-1 text-sm">
          <li>
            <strong>1.</strong> We broke 3 services: a crash on the LLM gateway, a memory leak on the inference API, then stale features in the pipeline.
          </li>
          <li>
            <strong>2.</strong> Watch the pipeline light up as the agent detects, diagnoses, fixes and verifies each one (about 60–90 s).
          </li>
          <li>
            <strong>3.</strong>{" "}
            {firstIncident ? (
              <Link href={`/incidents/${firstIncident}`} className="font-medium text-primary underline">
                Open an incident
              </Link>
            ) : (
              "Open an incident"
            )}{" "}
            to see why the agent chose its fix.
          </li>
        </ol>
        <button aria-label="Close guided demo" onClick={onClose} className="rounded p-1 hover:bg-bg">
          <X size={16} />
        </button>
      </div>
    </Card>
  );
}
