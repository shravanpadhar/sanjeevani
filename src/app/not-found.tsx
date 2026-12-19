import { LinkButton } from "@/components/ui";

export default function NotFound() {
  return (
    <div className="py-16 text-center">
      <h1 className="text-xl font-semibold">Page not found</h1>
      <p className="mt-2 text-muted">That page doesn&apos;t exist, or the incident belongs to another sandbox.</p>
      <LinkButton href="/demo" className="mt-6">
        Back to dashboard
      </LinkButton>
    </div>
  );
}
