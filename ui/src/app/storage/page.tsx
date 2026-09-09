import { HardDrive } from "lucide-react";
import PlaceholderPage from "@/components/ui/PlaceholderPage";

export default function StoragePage() {
  return (
    <PlaceholderPage
      icon={HardDrive}
      title="Storage"
      description="Persistent volumes and storage classes"
      willDisplay="persistent volumes, claims, and storage classes"
    />
  );
}
