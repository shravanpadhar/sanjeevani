import { Suspense } from "react";
import { Dashboard } from "./Dashboard";

export const metadata = { title: "Live dashboard · Sanjeevani" };

export default function DemoPage() {
  return (
    <Suspense>
      <Dashboard />
    </Suspense>
  );
}
